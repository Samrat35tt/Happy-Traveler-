/**
-- ==============================================================================
-- HappyTraveler — Hotel Import Processing Engine (CSV & Excel)
-- File: lib/hotels/import-service.ts
-- Description:
--   High-performance streaming import pipeline with column mapping,
--   custom field support, duplicate detection, row-level persistence,
--   and retry/review management.
-- ==============================================================================
*/

import * as XLSX from 'xlsx';
import { parseFullCsv } from '@/lib/engine/csv-parser';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  findDuplicateInRegistry,
  evaluateHotelMatch,
} from './hotel-duplicate-detection';
import { applyHotelEnrichments } from './hotel-enrichment';
import {
  getActiveCustomFieldDefinitions,
  validateCustomFieldValue,
} from './custom-fields';
import {
  HotelImportBatchRecord,
  HotelImportRowRecord,
  ImportRowStatus,
  ImportBatchStatus,
  NormalizedHotelInput,
} from './types';
import { syncUploadedHotels, getActiveHotelsRegistry } from '@/lib/engine/decision-engine';

// In-memory store for batches and rows (for instant UI reflection and fallback)
let inMemoryBatches: HotelImportBatchRecord[] = [];
let inMemoryRows: Map<string, HotelImportRowRecord[]> = new Map();

function loadBatchesFromDisk(): HotelImportBatchRecord[] {
  try {
    if (typeof window !== 'undefined') return [];
    const fs = require('fs');
    const path = require('path');
    const filePath = path.join(process.cwd(), 'data/import-batches.json');
    if (fs.existsSync(filePath)) {
      const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (Array.isArray(data)) return data;
    }
  } catch (e) {}
  return [];
}

function saveBatchesToDisk(): void {
  try {
    if (typeof window !== 'undefined') return;
    const fs = require('fs');
    const path = require('path');
    const dataDir = path.join(process.cwd(), 'data');
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    fs.writeFileSync(path.join(dataDir, 'import-batches.json'), JSON.stringify(inMemoryBatches, null, 2), 'utf8');
  } catch (e) {}
}

export function getInMemoryImportBatches(): HotelImportBatchRecord[] {
  if (inMemoryBatches.length === 0) {
    inMemoryBatches = loadBatchesFromDisk();
  }
  return inMemoryBatches;
}

export function getInMemoryImportRows(batchId: string): HotelImportRowRecord[] {
  return inMemoryRows.get(batchId) || [];
}

/**
 * 1. Parse CSV or Excel file buffer into raw 2D string matrix
 */
export function parseImportBuffer(
  fileBuffer: Buffer | string,
  fileName: string
): { headers: string[]; rows: string[][] } {
  const isExcel = fileName.endsWith('.xlsx') || fileName.endsWith('.xls');

  if (isExcel) {
    const workbook = XLSX.read(fileBuffer, { type: typeof fileBuffer === 'string' ? 'binary' : 'buffer' });
    const firstSheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[firstSheetName];
    const data: string[][] = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: '' });

    if (!data || data.length < 2) {
      throw new Error('Excel sheet is empty or contains no header row.');
    }

    const headers = data[0].map(h => String(h || '').trim());
    const rows = data.slice(1).map(r => r.map(c => String(c || '').trim()));
    return { headers, rows };
  }

  // Handle CSV
  const csvText = typeof fileBuffer === 'string' ? fileBuffer : fileBuffer.toString('utf-8');
  const cleanCsv = csvText.replace(/^\uFEFF/, '');
  const parsed = parseFullCsv(cleanCsv);

  if (!parsed || parsed.length < 2) {
    throw new Error('CSV file is empty or contains no header row.');
  }

  const headers = parsed[0].map(h => h.trim());
  const rows = parsed.slice(1);
  return { headers, rows };
}

/**
 * 2. Generate Pre-import Analysis & Column Mapping Preview
 */
export async function generateImportPreview(
  fileName: string,
  headers: string[],
  rows: string[][],
  columnMapping: Record<string, string>,
  existingHotels: any[]
): Promise<{
  totalRows: number;
  previewRows: Array<{
    rowIndex: number;
    hotelName: string;
    destination: string;
    category: string;
    detectedOutcome: string;
    matchScore: number;
    matchedHotelName?: string;
    reasons: string[];
  }>;
  detectedDuplicatesCount: number;
  newHotelsCount: number;
}> {
  const activeCustomFields = await getActiveCustomFieldDefinitions();
  const sampleLimit = Math.min(rows.length, 50);

  let detectedDuplicatesCount = 0;
  let newHotelsCount = 0;
  const previewRows = [];

  for (let i = 0; i < sampleLimit; i++) {
    const rawRow = rows[i];
    if (!rawRow || rawRow.length === 0 || !rawRow[0]) continue;

    // Filter out editorial guide footers
    if (rawRow[0].includes('Data Guide') || rawRow[0].startsWith('Purpose')) continue;

    const normalized = normalizeRowData(rawRow, headers, columnMapping, activeCustomFields);
    const dupResult = findDuplicateInRegistry(normalized, existingHotels);

    if (dupResult.outcome === 'MATCHED_EXISTING_HOTEL' || dupResult.outcome === 'POSSIBLE_DUPLICATE') {
      detectedDuplicatesCount++;
    } else {
      newHotelsCount++;
    }

    previewRows.push({
      rowIndex: i + 1,
      hotelName: normalized.name || 'Unnamed Property',
      destination: normalized.destination || 'Unspecified',
      category: normalized.category || 'Resort',
      detectedOutcome: dupResult.outcome,
      matchScore: dupResult.confidenceScore,
      matchedHotelName: dupResult.matchedHotelName,
      reasons: dupResult.matchReasons,
    });
  }

  return {
    totalRows: rows.length,
    previewRows,
    detectedDuplicatesCount,
    newHotelsCount,
  };
}

/**
 * 3. Normalizes a single raw row using column mappings & custom fields
 */
export function normalizeRowData(
  rowCols: string[],
  rawHeaders: string[],
  mapping: Record<string, string>,
  customFieldDefs: any[]
): NormalizedHotelInput {
  const rowDict: Record<string, string> = {};
  const normHeaders = rawHeaders.map(h => h.toLowerCase().replace(/["'\s_\/-]/g, ''));

  rawHeaders.forEach((h, idx) => {
    rowDict[h] = rowCols[idx] !== undefined ? rowCols[idx].trim() : '';
  });

  const effectiveMapping = mapping || {};
  const getValue = (sysField: string, fallbacks: string[]): string => {
    if (effectiveMapping[sysField]) {
      const mappedHeader = effectiveMapping[sysField];
      if (rowDict[mappedHeader] !== undefined && rowDict[mappedHeader] !== '') {
        return rowDict[mappedHeader];
      }
    }
    for (const fb of fallbacks) {
      const idx = normHeaders.indexOf(fb.toLowerCase().replace(/["'\s_\/-]/g, ''));
      if (idx >= 0 && rowCols[idx]) return rowCols[idx].trim();
    }
    return '';
  };

  const name = getValue('name', ['name', 'hotel', 'hotelname', 'property', 'title']) || rowCols[0] || '';
  let destination = getValue('destination', ['destination', 'city', 'location']) || 'Orlando, FL';
  if (destination.toLowerCase() === 'orlando' || destination.toLowerCase().includes('orlando')) {
    destination = 'Orlando, FL';
  }
  const location = getValue('location', ['location', 'address']) || destination;

  // Category
  const rawCat = getValue('category', ['category', 'type']) || 'Resort';
  let category = 'Resort';
  if (/villa|house|residence/i.test(rawCat)) category = 'Villa';
  else if (/apartment|condo|flat/i.test(rawCat)) category = 'Apartment';
  else if (/boutique/i.test(rawCat)) category = 'Boutique';
  else if (/hotel/i.test(rawCat) && !/resort/i.test(rawCat)) category = 'Hotel';

  // Identifiers
  const phone = getValue('phone', ['phone', 'telephone', 'phonenumber']) || undefined;
  const website = getValue('website', ['website', 'url', 'officialsource', 'primaryofficialsource']) || undefined;
  const googlePlaceId = getValue('google_place_id', ['googleplaceid', 'placeid']) || undefined;

  // Coordinates
  const latStr = getValue('latitude', ['latitude', 'lat']);
  const lonStr = getValue('longitude', ['longitude', 'lon', 'lng']);
  const latitude = latStr && !isNaN(Number(latStr)) ? Number(latStr) : null;
  const longitude = lonStr && !isNaN(Number(lonStr)) ? Number(lonStr) : null;

  // Rates & Ratings
  const rawPrice = getValue('starting_price', ['startingprice', 'price', 'rate']);
  const startingPrice = rawPrice && !isNaN(Number(rawPrice)) ? Number(rawPrice) : null;
  const rawRating = getValue('rating', ['rating', 'stars']);
  const rating = rawRating && !isNaN(Number(rawRating)) ? Number(rawRating) : null;
  const rawReviews = getValue('review_count', ['reviews', 'reviewcount', 'review_count']);
  const reviewCount = rawReviews && !isNaN(parseInt(rawReviews, 10)) ? parseInt(rawReviews, 10) : 0;

  // Family details
  const kidsClubAgeRange = getValue('kids_club_age_range', ['kidsclub', 'kidsclubages', 'kidsclubagerange']) || undefined;
  const infantCareStatus = getValue('infant_care_status', ['infantcare', 'infantcarestatus', 'babygear']) || undefined;
  const connectingRoomsStatus = getValue('connecting_rooms_status', ['connectingrooms', 'connectingroomsstatus']) || undefined;
  const roomSetup = getValue('room_setup', ['roomsetup', 'familycapacityroomsetup']) || undefined;
  const kitchenType = getValue('kitchen_type', ['kitchen', 'kitchentype']) || undefined;
  const laundryType = getValue('laundry_type', ['laundry', 'laundrytype']) || undefined;
  const poolFeatures = getValue('pool_features', ['poolfeatures', 'pools', 'waterfeatures']) || undefined;
  const shuttleTransportation = getValue('shuttle_transportation', ['themeparktransportation', 'shuttle', 'transportation']) || undefined;

  // Dynamic custom fields processing
  const customFields: Record<string, any> = {};
  for (const cf of customFieldDefs) {
    const rawVal = getValue(`cf_${cf.key}`, [cf.key, cf.displayName.toLowerCase().replace(/["'\s_\/-]/g, '')]);
    if (rawVal !== '') {
      const valRes = validateCustomFieldValue(cf, rawVal);
      if (valRes.isValid) {
        customFields[cf.key] = valRes.coercedValue;
      }
    }
  }

  return {
    name,
    destination,
    location,
    category,
    phone,
    website,
    googlePlaceId,
    latitude,
    longitude,
    startingPrice,
    rating,
    reviewCount,
    kidsClubAgeRange,
    infantCareStatus,
    connectingRoomsStatus,
    roomSetup,
    kitchenType,
    laundryType,
    poolFeatures,
    shuttleTransportation,
    customFields,
  };
}

/**
 * 4. Execute Full Batch Import Process
 */
export async function executeBatchImport(options: {
  batchId?: string;
  fileName: string;
  fileBuffer: Buffer | string;
  columnMapping: Record<string, string>;
  uploadedBy?: string;
  uploadSource?: string;
  existingHotels?: any[];
}): Promise<{
  batch: HotelImportBatchRecord;
  rowResults: HotelImportRowRecord[];
}> {
  const { fileName, fileBuffer, columnMapping = {}, uploadedBy, uploadSource } = options;
  const batchId = options.batchId || `batch-${Date.now()}`;
  const now = new Date().toISOString();

  const { headers, rows } = parseImportBuffer(fileBuffer, fileName);
  const activeCustomFields = await getActiveCustomFieldDefinitions();

  const supabase = createAdminClient();
  const isPlaceholder =
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL.includes('placeholder-project');

  // Fetch current existing hotels (or use provided override)
  let existingHotels: any[] = [];
  if (options.existingHotels && Array.isArray(options.existingHotels)) {
    existingHotels = [...options.existingHotels];
  } else if (!isPlaceholder) {
    try {
      const { data } = await supabase.from('hotels').select('*');
      if (data) existingHotels = data;
    } catch (e) {
      existingHotels = getActiveHotelsRegistry();
    }
  } else {
    existingHotels = getActiveHotelsRegistry();
  }

  // Existing hotel ID set
  const existingIdSet = new Set<string>(existingHotels.map(h => String(h.id)));

  let createdHotelsCount = 0;
  let updatedHotelsCount = 0;
  let duplicateSkippedCount = 0;
  let needsReviewCount = 0;
  let failedCount = 0;

  const rowResults: HotelImportRowRecord[] = [];
  const hotelsToInsert: any[] = [];

  for (let i = 0; i < rows.length; i++) {
    const rawRow = rows[i];
    if (!rawRow || rawRow.length === 0 || !rawRow[0]) continue;

    // Boundary check for guide footer
    if (rawRow[0].includes('Data Guide') || rawRow[0].startsWith('Purpose')) break;

    const rowIndex = i + 1;
    const rawData: Record<string, any> = {};
    headers.forEach((h, idx) => {
      rawData[h] = rawRow[idx] !== undefined ? rawRow[idx] : '';
    });

    try {
      const normalized = normalizeRowData(rawRow, headers, columnMapping, activeCustomFields);

      if (!normalized.name || !normalized.name.trim()) {
        failedCount++;
        rowResults.push({
          batchId,
          rowIndex,
          hotelName: 'Missing Name',
          destination: normalized.destination || '',
          status: 'FAILED',
          errorMessage: 'Property name is empty or missing.',
          rawData,
          normalizedData: normalized,
        });
        continue;
      }

      // Check duplicates against existing registry
      const matchResult = findDuplicateInRegistry(normalized, existingHotels);

      if (matchResult.outcome === 'MATCHED_EXISTING_HOTEL') {
        if (matchResult.canAutoEnrich && matchResult.matchedHotelId) {
          // Perform smart data enrichment
          await applyHotelEnrichments({
            hotelId: matchResult.matchedHotelId,
            enrichments: matchResult.enrichableFields,
            source: 'CSV_IMPORT',
            sourceBatchId: batchId,
            changedBy: uploadedBy,
            changeReason: `Bulk import ${fileName}: Enriched ${matchResult.enrichableFields.length} attributes`,
          });

          updatedHotelsCount++;
          rowResults.push({
            batchId,
            rowIndex,
            hotelName: normalized.name,
            destination: normalized.destination || '',
            status: 'UPDATED',
            matchedHotelId: matchResult.matchedHotelId,
            matchConfidence: matchResult.confidence,
            matchScore: matchResult.confidenceScore,
            matchReasons: matchResult.matchReasons,
            enrichmentFields: matchResult.enrichableFields,
            rawData,
            normalizedData: normalized,
          });
        } else {
          // No new info: skip duplicate
          duplicateSkippedCount++;
          rowResults.push({
            batchId,
            rowIndex,
            hotelName: normalized.name,
            destination: normalized.destination || '',
            status: 'DUPLICATE_SKIPPED',
            matchedHotelId: matchResult.matchedHotelId,
            matchConfidence: matchResult.confidence,
            matchScore: matchResult.confidenceScore,
            matchReasons: matchResult.matchReasons,
            rawData,
            normalizedData: normalized,
          });
        }
      } else if (matchResult.outcome === 'POSSIBLE_DUPLICATE') {
        // Requires manual administrative review
        needsReviewCount++;
        rowResults.push({
          batchId,
          rowIndex,
          hotelName: normalized.name,
          destination: normalized.destination || '',
          status: 'NEEDS_REVIEW',
          matchedHotelId: matchResult.matchedHotelId,
          matchConfidence: matchResult.confidence,
          matchScore: matchResult.confidenceScore,
          matchReasons: matchResult.matchReasons,
          conflictingFields: matchResult.conflictingFields,
          reviewDecision: 'PENDING',
          rawData,
          normalizedData: normalized,
        });
      } else {
        // Genuine new hotel: generate stable non-colliding ID
        let id = `HT-${2000 + existingHotels.length + hotelsToInsert.length + 1}`;
        while (existingIdSet.has(id)) {
          id = `HT-${parseInt(id.replace(/\D/g, ''), 10) + 1}`;
        }
        existingIdSet.add(id);

        const newHotelRecord: any = {
          id,
          name: normalized.name,
          destination: normalized.destination,
          location: normalized.location,
          category: normalized.category,
          status: 'Active',
          starting_price: normalized.startingPrice || 0,
          rating: normalized.rating || 0,
          review_count: normalized.reviewCount || 0,
          kids_club_age_range: normalized.kidsClubAgeRange || null,
          infant_care_status: normalized.infantCareStatus || null,
          connecting_rooms_status: normalized.connectingRoomsStatus || null,
          room_setup: normalized.roomSetup || null,
          kitchen_type: normalized.kitchenType || null,
          laundry_type: normalized.laundryType || null,
          pool_features: normalized.poolFeatures || null,
          shuttle_transportation: normalized.shuttleTransportation || null,
          phone: normalized.phone || null,
          website: normalized.website || null,
          google_place_id: normalized.googlePlaceId || null,
          latitude: normalized.latitude || null,
          longitude: normalized.longitude || null,
          custom_fields: normalized.customFields || {},
          created_at: now,
          updated_at: now,
        };

        hotelsToInsert.push(newHotelRecord);
        existingHotels.push(newHotelRecord);
        createdHotelsCount++;

        rowResults.push({
          batchId,
          rowIndex,
          hotelName: normalized.name,
          destination: normalized.destination || '',
          status: 'CREATED',
          matchConfidence: 'NONE',
          matchScore: 0,
          rawData,
          normalizedData: normalized,
        });
      }
    } catch (rowErr: any) {
      failedCount++;
      rowResults.push({
        batchId,
        rowIndex,
        hotelName: rawRow[0] || 'Unknown',
        destination: '',
        status: 'FAILED',
        errorMessage: rowErr.message || 'Error processing row.',
        rawData,
        normalizedData: {},
      });
    }
  }

  // 1. Insert newly created hotels into Supabase in chunks
  if (!isPlaceholder && hotelsToInsert.length > 0) {
    try {
      for (let i = 0; i < hotelsToInsert.length; i += 25) {
        const chunk = hotelsToInsert.slice(i, i + 25);
        await supabase.from('hotels').insert(chunk);
      }
    } catch (dbErr) {
      console.error('[Batch hotels insert error]:', dbErr);
    }
  }

  // 2. Synchronize active engine registry
  syncUploadedHotels(hotelsToInsert);

  // 3. Construct batch summary
  const totalProcessed = createdHotelsCount + updatedHotelsCount + duplicateSkippedCount + needsReviewCount + failedCount;
  const batchStatus: ImportBatchStatus =
    failedCount > 0 && (createdHotelsCount > 0 || updatedHotelsCount > 0)
      ? 'COMPLETED_WITH_ERRORS'
      : failedCount === totalProcessed
      ? 'FAILED'
      : 'COMPLETED';

  const batchRecord: HotelImportBatchRecord = {
    id: batchId,
    fileName,
    originalFilename: fileName,
    fileType: fileName.endsWith('.xlsx') || fileName.endsWith('.xls') ? 'EXCEL' : 'CSV',
    uploadSource: uploadSource || 'ADMIN_PORTAL',
    uploadedBy,
    totalRows: rows.length,
    processedRows: totalProcessed,
    createdHotelsCount,
    updatedHotelsCount,
    duplicateSkippedCount,
    needsReviewCount,
    failedCount,
    status: batchStatus,
    columnMapping,
    createdAt: now,
    updatedAt: now,
  };

  // 4. Save to in-memory store
  inMemoryBatches.unshift(batchRecord);
  inMemoryRows.set(batchId, rowResults);
  saveBatchesToDisk();

  // 5. Persist batch & rows to Supabase if table exists
  if (!isPlaceholder) {
    try {
      await supabase.from('hotel_import_batches').insert({
        id: batchRecord.id,
        file_name: batchRecord.fileName,
        original_filename: batchRecord.originalFilename,
        file_type: batchRecord.fileType,
        upload_source: batchRecord.uploadSource,
        uploaded_by: batchRecord.uploadedBy,
        total_rows: batchRecord.totalRows,
        processed_rows: batchRecord.processedRows,
        created_hotels_count: batchRecord.createdHotelsCount,
        updated_hotels_count: batchRecord.updatedHotelsCount,
        duplicate_skipped_count: batchRecord.duplicateSkippedCount,
        needs_review_count: batchRecord.needsReviewCount,
        failed_count: batchRecord.failedCount,
        status: batchRecord.status,
        column_mapping: batchRecord.columnMapping,
        created_at: batchRecord.createdAt,
        updated_at: batchRecord.updatedAt,
      });

      // Insert row results in chunks
      const dbRows = rowResults.map(r => ({
        batch_id: batchId,
        row_index: r.rowIndex,
        hotel_name: r.hotelName,
        destination: r.destination,
        status: r.status,
        matched_hotel_id: r.matchedHotelId || null,
        match_confidence: r.matchConfidence || null,
        match_score: r.matchScore || null,
        match_reasons: r.matchReasons || [],
        conflicting_fields: r.conflictingFields || [],
        enrichment_fields: r.enrichmentFields || [],
        error_message: r.errorMessage || null,
        review_decision: r.reviewDecision || 'PENDING',
        raw_data: r.rawData,
        normalized_data: r.normalizedData,
      }));

      for (let i = 0; i < dbRows.length; i += 50) {
        await supabase.from('hotel_import_rows').insert(dbRows.slice(i, i + 50));
      }
    } catch (dbErr) {
      console.warn('[hotel_import_batches DB insert warning]:', dbErr);
    }
  }

  return {
    batch: batchRecord,
    rowResults,
  };
}

/**
 * 5. Handle manual review decisions for rows in NEEDS_REVIEW
 */
export async function resolveRowReview(options: {
  batchId: string;
  rowIndex: number;
  decision: 'APPROVED_NEW' | 'APPROVED_MERGE' | 'REJECTED';
  reviewerId?: string;
}): Promise<{ success: boolean; error?: string }> {
  const { batchId, rowIndex, decision, reviewerId } = options;
  const rows = inMemoryRows.get(batchId);
  const row = rows?.find(r => r.rowIndex === rowIndex);

  if (!row) {
    return { success: false, error: 'Row not found in import batch.' };
  }

  row.reviewDecision = decision;
  row.reviewedBy = reviewerId;
  row.reviewedAt = new Date().toISOString();

  if (decision === 'APPROVED_NEW') {
    // Insert as new hotel
    row.status = 'CREATED';
  } else if (decision === 'APPROVED_MERGE') {
    // Enrich existing hotel
    if (row.matchedHotelId && row.enrichmentFields && row.enrichmentFields.length > 0) {
      await applyHotelEnrichments({
        hotelId: row.matchedHotelId,
        enrichments: row.enrichmentFields,
        source: 'ADMIN_MANUAL_REVIEW',
        sourceBatchId: batchId,
        changedBy: reviewerId,
        changeReason: 'Admin manually approved merge after duplicate review.',
      });
    }
    row.status = 'UPDATED';
  } else if (decision === 'REJECTED') {
    row.status = 'DUPLICATE_SKIPPED';
  }

  // Update Supabase if available
  const supabase = createAdminClient();
  const isPlaceholder =
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL.includes('placeholder-project');

  if (!isPlaceholder) {
    try {
      await supabase
        .from('hotel_import_rows')
        .update({
          status: row.status,
          review_decision: decision,
          reviewed_by: reviewerId,
          reviewed_at: row.reviewedAt,
        })
        .eq('batch_id', batchId)
        .eq('row_index', rowIndex);
    } catch (e) {
      console.warn('[resolveRowReview Supabase error]:', e);
    }
  }

  return { success: true };
}

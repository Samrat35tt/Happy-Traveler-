/**
-- ==============================================================================
-- HappyTraveler — Hotel Data Enrichment & Provenance Engine
-- File: lib/hotels/hotel-enrichment.ts
-- Description:
--   Implements Phase 3 smart data merging, non-destructive field enrichment,
--   and historical audit provenance for existing hotels.
-- ==============================================================================
*/

import { createAdminClient } from '@/lib/supabase/admin';
import { FieldEnrichment, NormalizedHotelInput } from './types';

export interface ApplyEnrichmentOptions {
  hotelId: string;
  enrichments: FieldEnrichment[];
  source: string; // e.g. 'ADMIN_MANUAL', 'CSV_IMPORT', 'EXCEL_IMPORT'
  sourceBatchId?: string;
  changedBy?: string;
  changeReason?: string;
}

export interface EnrichmentResult {
  success: boolean;
  hotelId: string;
  appliedCount: number;
  updatedFields: string[];
  error?: string;
}

/**
 * In-memory fallback for hotel change history
 */
const inMemoryChangeHistory: any[] = [];

export function getInMemoryChangeHistory(hotelId?: string) {
  if (hotelId) {
    return inMemoryChangeHistory.filter(h => h.hotel_id === hotelId);
  }
  return inMemoryChangeHistory;
}

/**
 * Applies verified field-level enrichments to an existing hotel record
 * and logs every change into hotel_change_history.
 */
export async function applyHotelEnrichments(
  options: ApplyEnrichmentOptions
): Promise<EnrichmentResult> {
  const { hotelId, enrichments, source, sourceBatchId, changedBy, changeReason } = options;

  if (!hotelId || !enrichments || enrichments.length === 0) {
    return {
      success: true,
      hotelId,
      appliedCount: 0,
      updatedFields: [],
    };
  }

  const supabase = createAdminClient();
  const isPlaceholder =
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL.includes('placeholder-project');

  // Build the update payload
  const updatePayload: Record<string, any> = {
    updated_at: new Date().toISOString(),
  };

  const historyRecords: any[] = [];
  const updatedFields: string[] = [];

  for (const enr of enrichments) {
    updatePayload[enr.field] = enr.newValue;
    updatedFields.push(enr.field);

    const historyEntry = {
      hotel_id: hotelId,
      field_name: enr.field,
      old_value: enr.oldValue !== undefined ? enr.oldValue : null,
      new_value: enr.newValue !== undefined ? enr.newValue : null,
      source,
      source_batch_id: sourceBatchId || null,
      changed_by: changedBy || null,
      change_reason: enr.reason || changeReason || 'Smart data enrichment',
      created_at: new Date().toISOString(),
    };

    historyRecords.push(historyEntry);
    inMemoryChangeHistory.unshift(historyEntry);
  }

  if (!isPlaceholder) {
    try {
      // 1. Update the hotel in Supabase
      const { error: updateErr } = await supabase
        .from('hotels')
        .update(updatePayload)
        .eq('id', hotelId);

      if (updateErr) {
        console.error('[Supabase hotel enrichment error]:', updateErr.message);
        return {
          success: false,
          hotelId,
          appliedCount: 0,
          updatedFields: [],
          error: updateErr.message,
        };
      }

      // 2. Insert change history records
      try {
        await supabase.from('hotel_change_history').insert(historyRecords);
      } catch (histErr) {
        // Non-blocking if table is being created
        console.warn('[hotel_change_history insert warning]:', histErr);
      }
    } catch (err: any) {
      console.error('[applyHotelEnrichments error]:', err);
      return {
        success: false,
        hotelId,
        appliedCount: 0,
        updatedFields: [],
        error: err.message || 'Database error applying enrichments',
      };
    }
  }

  return {
    success: true,
    hotelId,
    appliedCount: updatedFields.length,
    updatedFields,
  };
}

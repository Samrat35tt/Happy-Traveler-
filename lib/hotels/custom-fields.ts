/**
-- ==============================================================================
-- HappyTraveler — Dynamic Custom Fields Manager
-- File: lib/hotels/custom-fields.ts
-- Description:
--   Manages dynamic metadata definitions for custom hotel fields,
--   validates input values, and provides in-memory fallback for local dev.
-- ==============================================================================
*/

import { createAdminClient } from '@/lib/supabase/admin';
import { CustomFieldDefinition, CustomFieldType } from './types';

// Default initial system custom fields (e.g. EV charging, Pet policy)
export const DEFAULT_CUSTOM_FIELDS: CustomFieldDefinition[] = [
  {
    id: 'cf-ev-charging',
    key: 'ev_charging',
    displayName: 'EV Charging Stations',
    description: 'Availability of Level 2 or Tesla Superchargers on-site',
    fieldType: 'DROPDOWN',
    isRequired: false,
    options: ['Complimentary Level 2', 'Paid Level 2', 'Tesla Destination', 'None', 'Unknown'],
    placeholder: 'Select charging type',
    sortOrder: 1,
    isActive: true,
  },
  {
    id: 'cf-pet-friendly',
    key: 'pet_policy',
    displayName: 'Pet Policy & Amenities',
    description: 'Family pet boarding rules and fees',
    fieldType: 'TEXT',
    isRequired: false,
    placeholder: 'e.g. Dogs under 50lbs allowed ($75 fee)',
    sortOrder: 2,
    isActive: true,
  },
  {
    id: 'cf-stroller-rental',
    key: 'stroller_rental_available',
    displayName: 'On-site Stroller Rental',
    description: 'Whether families can rent single or double strollers directly at concierge',
    fieldType: 'BOOLEAN',
    isRequired: false,
    defaultValue: false,
    sortOrder: 3,
    isActive: true,
  },
];

let inMemoryCustomFields: CustomFieldDefinition[] = [...DEFAULT_CUSTOM_FIELDS];

/**
 * Fetch all active custom field definitions
 */
export async function getActiveCustomFieldDefinitions(): Promise<CustomFieldDefinition[]> {
  const supabase = createAdminClient();
  const isPlaceholder =
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL.includes('placeholder-project');

  if (!isPlaceholder) {
    try {
      const { data, error } = await supabase
        .from('hotel_custom_field_definitions')
        .select('*')
        .eq('is_active', true)
        .order('sort_order', { ascending: true });

      if (!error && Array.isArray(data) && data.length > 0) {
        return data.map(mapDbToCustomField);
      }
    } catch (e) {
      console.warn('[Custom fields DB fetch warning]:', e);
    }
  }

  return inMemoryCustomFields.filter(f => f.isActive).sort((a, b) => a.sortOrder - b.sortOrder);
}

/**
 * Fetch all custom field definitions (including inactive for admin management)
 */
export async function getAllCustomFieldDefinitions(): Promise<CustomFieldDefinition[]> {
  const supabase = createAdminClient();
  const isPlaceholder =
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL.includes('placeholder-project');

  if (!isPlaceholder) {
    try {
      const { data, error } = await supabase
        .from('hotel_custom_field_definitions')
        .select('*')
        .order('sort_order', { ascending: true });

      if (!error && Array.isArray(data) && data.length > 0) {
        return data.map(mapDbToCustomField);
      }
    } catch (e) {
      console.warn('[Custom fields DB fetch warning]:', e);
    }
  }

  return inMemoryCustomFields.sort((a, b) => a.sortOrder - b.sortOrder);
}

/**
 * Save or update a custom field definition
 */
export async function saveCustomFieldDefinition(
  definition: Partial<CustomFieldDefinition> & { displayName: string; fieldType: CustomFieldType }
): Promise<{ success: boolean; definition?: CustomFieldDefinition; error?: string }> {
  // Normalize key
  const key = (
    definition.key ||
    definition.displayName.toLowerCase().replace(/[^a-z0-9]/g, '_').replace(/_+/g, '_').slice(0, 50)
  ).replace(/^_+|_+$/g, '');

  if (!key) {
    return { success: false, error: 'Field key is required and must contain alphanumeric characters' };
  }

  const id = definition.id || `cf-${Date.now()}`;
  const now = new Date().toISOString();

  const fieldRecord: CustomFieldDefinition = {
    id,
    key,
    displayName: definition.displayName.trim(),
    description: definition.description?.trim(),
    fieldType: definition.fieldType,
    isRequired: Boolean(definition.isRequired),
    defaultValue: definition.defaultValue !== undefined ? definition.defaultValue : null,
    placeholder: definition.placeholder?.trim(),
    options: Array.isArray(definition.options) ? definition.options : [],
    validationRules: definition.validationRules || {},
    sortOrder: Number(definition.sortOrder) || inMemoryCustomFields.length + 1,
    isActive: definition.isActive !== undefined ? Boolean(definition.isActive) : true,
    createdAt: definition.createdAt || now,
    updatedAt: now,
  };

  // Update in-memory registry
  const existingIndex = inMemoryCustomFields.findIndex(f => f.id === id || f.key === key);
  if (existingIndex >= 0) {
    inMemoryCustomFields[existingIndex] = fieldRecord;
  } else {
    inMemoryCustomFields.push(fieldRecord);
  }

  const supabase = createAdminClient();
  const isPlaceholder =
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL.includes('placeholder-project');

  if (!isPlaceholder) {
    try {
      const dbPayload = {
        id: fieldRecord.id,
        key: fieldRecord.key,
        display_name: fieldRecord.displayName,
        description: fieldRecord.description,
        field_type: fieldRecord.fieldType,
        is_required: fieldRecord.isRequired,
        default_value: fieldRecord.defaultValue,
        placeholder: fieldRecord.placeholder,
        options: fieldRecord.options,
        validation_rules: fieldRecord.validationRules,
        sort_order: fieldRecord.sortOrder,
        is_active: fieldRecord.isActive,
        updated_at: fieldRecord.updatedAt,
      };

      const { error } = await supabase
        .from('hotel_custom_field_definitions')
        .upsert(dbPayload, { onConflict: 'key' });

      if (error) {
        console.warn('[Supabase custom field upsert warning]:', error.message);
      }
    } catch (e: any) {
      console.warn('[Supabase custom field upsert error]:', e.message);
    }
  }

  return { success: true, definition: fieldRecord };
}

/**
 * Toggle active state of a custom field
 */
export async function toggleCustomFieldActive(id: string): Promise<boolean> {
  const field = inMemoryCustomFields.find(f => f.id === id);
  if (!field) return false;

  field.isActive = !field.isActive;
  field.updatedAt = new Date().toISOString();

  const supabase = createAdminClient();
  const isPlaceholder =
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL.includes('placeholder-project');

  if (!isPlaceholder) {
    try {
      await supabase
        .from('hotel_custom_field_definitions')
        .update({ is_active: field.isActive, updated_at: field.updatedAt })
        .eq('id', id);
    } catch (e) {
      console.warn('[toggleCustomFieldActive error]:', e);
    }
  }

  return field.isActive;
}

/**
 * Validates a value against a custom field definition
 */
export function validateCustomFieldValue(
  def: CustomFieldDefinition,
  value: any
): { isValid: boolean; coercedValue: any; error?: string } {
  // Required check
  if (def.isRequired && (value === undefined || value === null || value === '')) {
    return { isValid: false, coercedValue: null, error: `${def.displayName} is required` };
  }

  if (value === undefined || value === null || value === '') {
    return { isValid: true, coercedValue: def.defaultValue ?? null };
  }

  switch (def.fieldType) {
    case 'TEXT':
    case 'LONG_TEXT': {
      const str = String(value).trim();
      if (def.validationRules?.minLength && str.length < def.validationRules.minLength) {
        return { isValid: false, coercedValue: str, error: `Must be at least ${def.validationRules.minLength} characters` };
      }
      if (def.validationRules?.maxLength && str.length > def.validationRules.maxLength) {
        return { isValid: false, coercedValue: str, error: `Exceeds max length of ${def.validationRules.maxLength}` };
      }
      return { isValid: true, coercedValue: str };
    }

    case 'NUMBER': {
      const num = Number(value);
      if (isNaN(num)) {
        return { isValid: false, coercedValue: null, error: 'Must be a valid number' };
      }
      if (def.validationRules?.min !== undefined && num < def.validationRules.min) {
        return { isValid: false, coercedValue: num, error: `Must be at least ${def.validationRules.min}` };
      }
      if (def.validationRules?.max !== undefined && num > def.validationRules.max) {
        return { isValid: false, coercedValue: num, error: `Must be at most ${def.validationRules.max}` };
      }
      return { isValid: true, coercedValue: num };
    }

    case 'BOOLEAN': {
      if (typeof value === 'boolean') return { isValid: true, coercedValue: value };
      const strVal = String(value).toLowerCase().trim();
      if (strVal === 'true' || strVal === '1' || strVal === 'yes' || strVal === 'y') {
        return { isValid: true, coercedValue: true };
      }
      if (strVal === 'false' || strVal === '0' || strVal === 'no' || strVal === 'n') {
        return { isValid: true, coercedValue: false };
      }
      return { isValid: false, coercedValue: false, error: 'Must be yes/no or true/false' };
    }

    case 'DATE': {
      const date = new Date(value);
      if (isNaN(date.getTime())) {
        return { isValid: false, coercedValue: null, error: 'Must be a valid date' };
      }
      return { isValid: true, coercedValue: date.toISOString().split('T')[0] };
    }

    case 'URL': {
      const str = String(value).trim();
      try {
        const urlToTest = str.startsWith('http://') || str.startsWith('https://') ? str : `https://${str}`;
        new URL(urlToTest);
        return { isValid: true, coercedValue: urlToTest };
      } catch {
        return { isValid: false, coercedValue: str, error: 'Must be a valid URL' };
      }
    }

    case 'EMAIL': {
      const str = String(value).trim();
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(str)) {
        return { isValid: false, coercedValue: str, error: 'Must be a valid email address' };
      }
      return { isValid: true, coercedValue: str };
    }

    case 'DROPDOWN': {
      const str = String(value).trim();
      const options = def.options || [];
      const match = options.find(opt => opt.toLowerCase() === str.toLowerCase());
      if (options.length > 0 && !match) {
        return { isValid: false, coercedValue: str, error: `Must be one of: ${options.join(', ')}` };
      }
      return { isValid: true, coercedValue: match || str };
    }

    case 'MULTI_SELECT': {
      let items: string[] = [];
      if (Array.isArray(value)) {
        items = value.map(v => String(v).trim());
      } else if (typeof value === 'string') {
        items = value.split(/[,;]/).map(s => s.trim()).filter(Boolean);
      }
      return { isValid: true, coercedValue: items };
    }

    default:
      return { isValid: true, coercedValue: value };
  }
}

function mapDbToCustomField(row: any): CustomFieldDefinition {
  return {
    id: row.id,
    key: row.key,
    displayName: row.display_name,
    description: row.description,
    fieldType: row.field_type as CustomFieldType,
    isRequired: Boolean(row.is_required),
    defaultValue: row.default_value,
    placeholder: row.placeholder,
    options: Array.isArray(row.options) ? row.options : [],
    validationRules: row.validation_rules || {},
    sortOrder: row.sort_order || 0,
    isActive: Boolean(row.is_active),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

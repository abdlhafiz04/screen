import { FRICTION_TYPES } from './constants.js';

export function validateEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());
}

export function validatePolicyPatch(patch = {}) {
  const errors = [];
  const numericRanges = [
    ['dailyGoalMinutes', 15, 960],
    ['sessionLimitMinutes', 5, 240],
    ['dailyPickupLimit', 5, 500],
    ['scrollBurstLimit', 10, 500],
    ['extremeRiskThreshold', 40, 100],
    ['warningRiskThreshold', 20, 95],
    ['grayscaleRiskThreshold', 30, 99],
    ['lateNightStartHour', 0, 23],
    ['lateNightEndHour', 0, 23],
    ['lateNightMultiplier', 1, 2.5],
    ['strictCooldownMinutes', 1, 1440],
    ['emergencySosDailyQuota', 0, 10],
    ['emergencySosMinutes', 1, 30],
    ['timezoneOffsetMinutes', -720, 840],
  ];

  for (const [key, min, max] of numericRanges) {
    if (patch[key] !== undefined) {
      const n = Number(patch[key]);
      if (!Number.isFinite(n) || n < min || n > max) {
        errors.push(`${key} must be between ${min} and ${max}.`);
      }
    }
  }

  if (patch.frictionType !== undefined && !FRICTION_TYPES.includes(patch.frictionType)) {
    errors.push(`frictionType must be one of: ${FRICTION_TYPES.join(', ')}.`);
  }

  return errors;
}

export function validateAppRule(input = {}) {
  const errors = [];
  if (!input.name || String(input.name).trim().length < 2) {
    errors.push('App name must be at least 2 characters.');
  }
  const limit = Number(input.limitMinutes ?? 30);
  if (!Number.isFinite(limit) || limit < 1 || limit > 1440) {
    errors.push('limitMinutes must be between 1 and 1440.');
  }
  return errors;
}

export function validateSchedule(input = {}) {
  const errors = [];
  if (!input.name || String(input.name).trim().length < 2) {
    errors.push('Schedule name must be at least 2 characters.');
  }
  for (const field of ['startHour', 'endHour']) {
    const val = Number(input[field]);
    if (!Number.isInteger(val) || val < 0 || val > 23) {
      errors.push(`${field} must be an integer 0–23.`);
    }
  }
  for (const field of ['startMinute', 'endMinute']) {
    if (input[field] !== undefined) {
      const val = Number(input[field]);
      if (!Number.isInteger(val) || val < 0 || val > 59) {
        errors.push(`${field} must be an integer 0–59.`);
      }
    }
  }
  return errors;
}

export function escapeCsvCell(value) {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

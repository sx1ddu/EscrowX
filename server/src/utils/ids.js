import mongoose from 'mongoose';

export function assertObjectId(value, fieldName = 'id') {
  if (typeof value !== 'string' && !(value instanceof mongoose.Types.ObjectId)) {
    throw new TypeError(`${fieldName} must be a valid ObjectId`);
  }
  const str = String(value);
  if (!mongoose.Types.ObjectId.isValid(str)) {
    throw new TypeError(`${fieldName} must be a valid 24-hex ObjectId`);
  }
  return str;
}

export function toObjectId(value, fieldName = 'id') {
  return new mongoose.Types.ObjectId(assertObjectId(value, fieldName));
}

export function requireFilterId(filter, field = '_id') {
  if (!filter || typeof filter !== 'object' || !filter[field]) {
    throw new TypeError(`Query filter must specify a valid ${field}`);
  }
  assertObjectId(filter[field], field);
  return filter;
}

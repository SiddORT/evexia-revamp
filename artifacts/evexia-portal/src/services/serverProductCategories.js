import { productCategoryRequest } from '../auth/adminSession.js';
import { downloadServerBlob } from './downloads.js';
import { catalogueRate } from './rates.js';

function categoryQueryParams(params = {}, extra = {}) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...params, ...extra })) {
    if (value === undefined || value === null) continue;
    if (key === 'tags') {
      if (Array.isArray(value)) {
        for (const tag of value) {
          if (tag !== undefined && tag !== null && String(tag).trim()) search.append('tags', String(tag));
        }
      }
      continue;
    }
    search.set(key, String(value));
  }
  return search;
}

export const listProductCategories = (params, signal) => productCategoryRequest('', { params: categoryQueryParams(params), signal });
export const suggestProductCategoryTags = (query, selected, signal) => productCategoryRequest('/tag-suggestions', {
  params: new URLSearchParams([['query', query], ['limit', '20'], ...selected.map((tag) => ['exclude', tag])]), signal,
});
// Omission is intentional, especially on edit: never round-trip a hidden price.
const priceWrite = (body) => body.unit_price === undefined ? body : { ...body, unit_price: body.unit_price.trim() ? catalogueRate(body.unit_price) : '' };
export const createProductCategory = (body) => productCategoryRequest('', { body: priceWrite(body) });
export const getProductCategory = (id) => productCategoryRequest(`/${id}`);
export const editProductCategory = (record, values) => productCategoryRequest(`/${record.id}/edit`, { body: { ...priceWrite(values), expected_version: record.version } });
export const statusProductCategory = (record, status) => productCategoryRequest(`/${record.id}/status`, { body: { status, expected_version: record.version } });
export const deleteProductCategory = (record) => productCategoryRequest(`/${record.id}/delete`, { body: { expected_version: record.version } });
export const reviewProductCategories = (file) => productCategoryRequest('/import/review', { file, params: { filename: file.name } });
export const importProductCategories = (file, digest) => productCategoryRequest('/import/commit', { file, params: { filename: file.name, digest, confirm: true } });
export const exportProductCategories = (params, format, signal) => productCategoryRequest('/export', { params: categoryQueryParams(params, { format }), download: true, signal });
export const sampleProductCategories = (format, signal) => productCategoryRequest('/sample', { params: { format }, download: true, signal });
export const downloadProductCategoryFile = (blob, format, sample = false) => downloadServerBlob(blob, `evexia-allergen-category-${sample ? 'template' : 'master'}.${format}`);

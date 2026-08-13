// 元数据标签解析：把 AI 返回的中文 tag / 别名映射为前端 canonical key。

export interface MetadataTagItem {
  key: string;
  label?: string;
  aliases?: string[];
}

export interface MetadataTagGroup {
  tags?: MetadataTagItem[];
}

export interface MetadataTagOptions {
  fields?: MetadataTagItem[];
  tagGroups?: MetadataTagGroup[];
  matchField?: (tag: string) => MetadataTagItem | null | undefined;
}

export interface MetadataTagResult {
  key: string;
  label: string;
  matched: boolean;
}

interface MetadataTagCandidate {
  normalized: string;
  key: string;
  label: string;
}

export function normalizeMetadataTag(value = ''): string {
  return String(value || '').trim().replace(/[\s　_/（）()\-—:：]+/g, '').toLowerCase();
}

export function resolveMetadataTag(
  tag = '',
  { fields = [], tagGroups = [], matchField }: MetadataTagOptions = {}
): MetadataTagResult {
  const raw = String(tag || '').trim();
  if (!raw) return { key: '', label: '', matched: false };
  if (raw === '__ignore__') return { key: '__ignore__', label: '__ignore__', matched: true };

  const candidates: MetadataTagCandidate[] = [];
  const add = (value: string | undefined, key: string, label = ''): void => {
    const normalized = normalizeMetadataTag(value);
    if (normalized && key) candidates.push({ normalized, key, label: label || value || key });
  };

  fields.forEach(field => {
    add(field.key, field.key, field.label);
    add(field.label, field.key, field.label);
    field.aliases?.forEach(alias => add(alias, field.key, field.label));
  });
  tagGroups.forEach(group => group.tags?.forEach(tagItem => {
    add(tagItem.key, tagItem.key, tagItem.label);
    add(tagItem.label, tagItem.key, tagItem.label);
    tagItem.aliases?.forEach(alias => add(alias, tagItem.key, tagItem.label));
  }));

  const found = candidates.find(item => item.normalized === normalizeMetadataTag(raw));
  if (found) return { key: found.key, label: found.label || found.key, matched: true };
  const matched = matchField?.(raw);
  if (matched) return { key: matched.key, label: matched.label || matched.key, matched: true };
  return { key: '', label: raw, matched: false };
}

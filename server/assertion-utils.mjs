export function buildAssertionLabel(a) {
  if (a.label && String(a.label).trim()) return String(a.label).trim();
  const t = a.target ? `"${a.target}"` : 'element';
  switch (a.type) {
    case 'text_visible':
      return `Page displays "${a.expected}"`;
    case 'text_not_visible':
      return `Page does not display "${a.expected}"`;
    case 'element_visible':
      return `Element ${t} is visible`;
    case 'element_not_visible':
      return `Element ${t} is hidden/absent`;
    case 'element_text':
      return `${t} text ${a.operator || 'contains'} "${a.expected}"`;
    case 'element_attribute':
      return `${t} [${a.attribute || 'value'}] ${a.operator || 'equals'} "${a.expected}"`;
    case 'element_count':
      return `Count of ${t} ${a.operator || 'equals'} ${a.expected}`;
    case 'url_contains':
      return `URL contains "${a.expected}"`;
    case 'url_equals':
      return `URL equals "${a.expected}"`;
    case 'title_contains':
      return `Page title contains "${a.expected}"`;
    case 'title_equals':
      return `Page title equals "${a.expected}"`;
    case 'no_console_errors':
      return 'Zero browser console or uncaught page errors';
    case 'custom_eval':
      return `Custom JS check matches "${a.expected || 'truthy'}"`;
    default:
      return `Verify ${a.expected || a.type}`;
  }
}

export function matchAssertionValue(actualRaw, expectedRaw, operator = 'contains') {
  const actual = String(actualRaw ?? '');
  const expected = String(expectedRaw ?? '');
  const op = operator || 'contains';

  if (op === 'truthy') {
    const lower = actual.trim().toLowerCase();
    return (
      Boolean(actual.trim()) &&
      lower !== 'false' &&
      lower !== '0' &&
      lower !== 'null' &&
      lower !== 'undefined'
    );
  }
  if (op === 'equals') {
    return actual.trim() === expected.trim();
  }
  if (op === 'not_contains') {
    return !actual.toLowerCase().includes(expected.toLowerCase());
  }
  if (op === 'matches') {
    try {
      return new RegExp(expected, 'i').test(actual);
    } catch {
      return false;
    }
  }
  if (op === 'gte' || op === 'lte' || op === 'gt') {
    const aNum = Number(actual);
    const eNum = Number(expected);
    if (Number.isNaN(aNum) || Number.isNaN(eNum)) return false;
    if (op === 'gte') return aNum >= eNum;
    if (op === 'lte') return aNum <= eNum;
    return aNum > eNum;
  }
  return actual.toLowerCase().includes(expected.toLowerCase());
}

function normalizeLine(line) {
  return String(line || '').replace(/\r/g, '').trim();
}

function stripSequenceNumber(line) {
  const text = normalizeLine(line);
  if (!text || text.startsWith('*')) return '';
  return text.replace(/^\d{6}\s*/, '').trim();
}

function parsePictureSize(picture) {
  const trimmed = String(picture || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!trimmed) return 0;

  const base = trimmed.replace(/\s*(?:COMP(?:-3)?|PACKED-DECIMAL).*$/i, '');

  const directNumeric = base.match(/^S?9\((\d+)\)$/i) || base.match(/^S?9\((\d+)\)$/i);
  if (directNumeric) return Number(directNumeric[1]);

  const directAlpha = base.match(/^[XAN]\((\d+)\)$/i) || base.match(/^[A-Z]\((\d+)\)$/i);
  if (directAlpha) return Number(directAlpha[1]);

  const plainNumeric = base.match(/^S?9+$/i);
  if (plainNumeric) return base.replace(/[^9]/g, '').length;

  const plainAlpha = base.match(/^[A-Z]+$/i);
  if (plainAlpha) return base.replace(/[^A-Z]/g, '').length;

  return 0;
}

function getDisplayNumericLength(pic) {
  const value = String(pic || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!value) return 0;

  const base = value.replace(/\s*(?:COMP(?:-3)?|PACKED-DECIMAL).*$/i, '');
  const match = base.match(/S?9\((\d+)\)/i) || base.match(/S?9+/i);
  if (!match) return 0;

  const digits = /\((\d+)\)/.test(base) ? Number(base.match(/\((\d+)\)/)[1]) : base.replace(/[^9]/g, '').length;
  return digits + (base.includes('S') ? 1 : 0);
}

function getPackedDecimalLength(pic) {
  const value = String(pic || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!value) return 0;

  const base = value.replace(/\s*(?:COMP(?:-3)?|PACKED-DECIMAL).*$/i, '');
  const match = base.match(/S?9\((\d+)\)/i) || base.match(/S?9+/i);
  if (!match) return 0;

  const digits = /\((\d+)\)/.test(base) ? Number(base.match(/\((\d+)\)/)[1]) : base.replace(/[^9]/g, '').length;
  return Math.floor((digits + 1) / 2);
}

function getFieldSize(field) {
  const definition = String(field || '').trim();
  if (!definition) return 0;

  const pictureMatch = definition.match(/(?:PIC|PICTURE)\s+(?:IS\s+)?(.+?)(?=\s*(?:COMP(?:-3)?|PACKED-DECIMAL|\.|$))/i);
  if (pictureMatch) {
    const pic = pictureMatch[1].trim();
    const upper = pic.toUpperCase().replace(/\s+/g, '');

    if (/COMP-3|PACKED-DECIMAL/i.test(definition)) {
      return getPackedDecimalLength(upper);
    }

    if (/S?9/i.test(upper)) {
      return getDisplayNumericLength(upper);
    }

    return parsePictureSize(upper);
  }

  const usageMatch = definition.match(/USAGE\s+IS\s+([A-Z0-9-]+)/i);
  if (usageMatch) {
    const usage = usageMatch[1].toUpperCase();
    if (usage.includes('COMP-3') || usage.includes('PACKED-DECIMAL')) return 1;
    return 4;
  }

  return 0;
}

function getOccursMultiplier(text) {
  const match = String(text || '').match(/OCCURS\s+(\d+)\s+TIMES/i);
  return match ? Number(match[1]) : 1;
}

function parseFieldInfo(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return null;

  const nameMatch = trimmed.match(/^([A-Z0-9-]+)\b/i);
  const name = nameMatch ? nameMatch[1] : '';
  if (!name) return null;

  const occurs = getOccursMultiplier(trimmed);
  const hasPic = /(?:PIC|PICTURE|USAGE)/i.test(trimmed);

  return {
    name,
    occurs,
    kind: hasPic ? 'leaf' : 'group',
    size: hasPic ? getFieldSize(trimmed) : 0,
    raw: trimmed
  };
}

function parseCobolTree(lines) {
  const root = { name: 'ROOT', level: 0, occurs: 1, kind: 'group', children: [] };
  const stack = [root];
  let pending = null;

  const flushPending = () => {
    if (!pending) return;
    const match = pending.match(/^\s*(\d{2})\s+(.+)$/);
    if (!match) {
      pending = null;
      return;
    }

    const level = Number(match[1]);
    const text = match[2].trim();
    const info = parseFieldInfo(text);
    if (!info) {
      pending = null;
      return;
    }

    while (stack.length > 1 && level <= stack[stack.length - 1].level) {
      stack.pop();
    }

    const node = {
      ...info,
      level,
      parent: stack[stack.length - 1],
      children: []
    };

    stack[stack.length - 1].children.push(node);
    stack.push(node);
    pending = null;
  };

  for (const raw of Array.isArray(lines) ? lines : String(lines || '').split(/\r?\n/)) {
    const cleaned = stripSequenceNumber(raw);
    if (!cleaned || cleaned.startsWith('*')) {
      if (pending) {
        flushPending();
      }
      continue;
    }

    const isContinuation = !/^\d{2}\s+/.test(cleaned) && /^(?:PIC|PICTURE|USAGE)/i.test(cleaned);
    if (isContinuation && pending) {
      pending += ` ${cleaned}`;
      continue;
    }

    if (pending) {
      flushPending();
    }

    const match = cleaned.match(/^\s*(\d{2})\s+(.+)$/);
    if (!match) continue;

    pending = `${match[1]} ${match[2].trim()}`;
  }

  flushPending();
  return root;
}

function computeTreeSize(node, inheritedMultiplier = 1) {
  const totalMultiplier = inheritedMultiplier * (node.occurs || 1);

  if (node.kind === 'leaf') {
    return (node.size || 0) * totalMultiplier;
  }

  let total = 0;
  for (const child of node.children || []) {
    total += computeTreeSize(child, totalMultiplier);
  }
  return total;
}

function flattenLeaves(node, inheritedMultiplier = 1, items = []) {
  const totalMultiplier = inheritedMultiplier * (node.occurs || 1);

  if (node.kind === 'leaf') {
    items.push({
      name: node.name,
      size: (node.size || 0) * totalMultiplier,
      occurs: node.occurs || 1,
      definition: node.raw
    });
    return items;
  }

  for (const child of node.children || []) {
    flattenLeaves(child, totalMultiplier, items);
  }
  return items;
}

function calculateRecordLength(lines) {
  const tree = parseCobolTree(lines);
  const items = flattenLeaves(tree);
  const totalBytes = items.reduce((sum, item) => sum + (item.size || 0), 0);
  return { totalBytes, items };
}

function readCopyBlock(copybookLines, copyName) {
  if (!Array.isArray(copybookLines) || !copyName) return [];

  const target = copyName.toUpperCase();
  const startIndex = copybookLines.findIndex((line) => {
    const value = stripSequenceNumber(line);
    return /^01\s+/i.test(value) && value.toUpperCase().includes(target);
  });

  if (startIndex < 0) return [];

  const result = [];
  for (let i = startIndex + 1; i < copybookLines.length; i += 1) {
    const value = stripSequenceNumber(copybookLines[i]);
    if (!value || value.startsWith('*')) continue;

    const match = value.match(/^\s*(\d{2})\s+/);
    if (!match) continue;

    const level = Number(match[1]);
    if (level >= 50) break;
    if (level <= 49) {
      result.push(value);
    }
  }

  return result;
}

function analyzeCopybook(lines) {
  const cleaned = Array.isArray(lines) ? lines : String(lines || '').split(/\r?\n/);
  const tree = parseCobolTree(cleaned);
  const items = [];
  let cursor = 0;

  function walk(node, inheritedMultiplier = 1) {
    const multiplier = inheritedMultiplier * (node.occurs || 1);

    if (node.kind === 'leaf') {
      const size = (node.size || 0) * multiplier;
      items.push({
        name: node.name,
        size,
        occurs: node.occurs || 1,
        start: cursor,
        end: cursor + size,
        definition: node.raw
      });
      cursor += size;
      return;
    }

    for (const child of node.children || []) {
      walk(child, multiplier);
    }
  }

  for (const child of tree.children || []) {
    walk(child, 1);
  }

  return items;
}

function parseCobolLength({ source, copybook, mode = 'copybook-only' }) {
  const sourceLines = Array.isArray(source) ? source : String(source || '').split(/\r?\n/);
  const copybookLines = Array.isArray(copybook) ? copybook : String(copybook || '').split(/\r?\n/);

  if (mode !== 'with-main') {
    const targetLines = copybookLines.filter((line) => String(line || '').trim().length > 0).length > 0
      ? copybookLines
      : sourceLines;
    const items = analyzeCopybook(targetLines);
    const totalBytes = items.reduce((sum, item) => sum + (item.size || 0), 0);

    return {
      totalBytes,
      copyEntries: [],
      sourceLines: targetLines,
      items
    };
  }

  const copyEntries = [];
  const expandedSource = [];
  let totalBytes = 0;

  for (const line of sourceLines) {
    const normalized = stripSequenceNumber(line);
    if (!normalized || normalized.startsWith('*')) continue;

    if (/^COPY\s+/i.test(normalized)) {
      const copyName = normalized.replace(/^COPY\s+/i, '').replace(/[.\s]+$/, '');
      const relevant = readCopyBlock(copybookLines, copyName);
      if (relevant.length === 0) {
        copyEntries.push({ name: copyName, status: 'missing', skipped: true });
        continue;
      }

      const subtotal = analyzeCopybook(relevant);
      totalBytes += subtotal.reduce((sum, item) => sum + item.size, 0);
      copyEntries.push({ name: copyName, status: 'resolved', size: subtotal.reduce((sum, item) => sum + item.size, 0), items: subtotal });
      continue;
    }

    expandedSource.push(normalized);
  }

  const directTotal = analyzeCopybook(expandedSource);
  totalBytes += directTotal.reduce((sum, item) => sum + item.size, 0);

  return {
    totalBytes,
    copyEntries,
    sourceLines: expandedSource,
    items: directTotal
  };
}

export {
  parseCobolLength,
  calculateRecordLength,
  analyzeCopybook,
  getDisplayNumericLength,
  getPackedDecimalLength,
  parsePictureSize,
  getFieldSize
};

globalThis.parseCobolLength = parseCobolLength;
globalThis.calculateRecordLength = calculateRecordLength;
globalThis.analyzeCopybook = analyzeCopybook;
globalThis.getDisplayNumericLength = getDisplayNumericLength;
globalThis.getPackedDecimalLength = getPackedDecimalLength;
globalThis.parsePictureSize = parsePictureSize;
globalThis.getFieldSize = getFieldSize;

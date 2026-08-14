(function initializeApp() {
  const parserApi = window.parseCobolLength;
  if (typeof parserApi !== 'function') {
    return;
  }

  const sourceEl = document.getElementById('source');
  const copybookPanel = document.getElementById('copybookPanel');
  const outputEl = document.getElementById('output');
  const totalValueEl = document.getElementById('totalValue');
  const copyValueEl = document.getElementById('copyValue');
  const fieldValueEl = document.getElementById('fieldValue');
  const fieldTableBodyEl = document.getElementById('fieldTableBody');
  const fieldFilterEl = document.getElementById('fieldFilter');

  if (!sourceEl || !outputEl || !totalValueEl || !copyValueEl || !fieldValueEl || !fieldTableBodyEl) {
    return;
  }

  let latestFieldItems = [];

  function decodeTextBytes(bytes) {
    const decoders = ['utf-8', 'utf-8-sig', 'cp932', 'shift_jis'];

    for (const encoding of decoders) {
      try {
        return new TextDecoder(encoding, { fatal: true }).decode(bytes);
      } catch {
        // Continue trying the next supported encoding.
      }
    }

    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  }

  async function readTextFromBlob(blob) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return decodeTextBytes(bytes);
  }

  function splitSourceAndCopybook(text) {
    const content = String(text || '');
    const marker = /===\s*COPYBOOK\s*===/i;
    const match = content.match(marker);

    if (!match) {
      return { source: content, copybook: '' };
    }

    const index = match.index ?? 0;
    const before = content.slice(0, index).trimEnd();
    const after = content.slice(index + match[0].length).trimStart();

    return { source: before, copybook: after };
  }

  function renderTable(items = []) {
    const filterValue = (fieldFilterEl?.value || '').trim().toLowerCase();
    const filteredItems = (items || []).filter((item) => {
      if (!filterValue) return true;
      return String(item.name || '').toLowerCase().includes(filterValue);
    });

    if (!filteredItems.length) {
      fieldTableBodyEl.innerHTML = '<tr><td colspan="5">ñ≥ïÑçáóìà </td></tr>';
      return;
    }

    fieldTableBodyEl.innerHTML = filteredItems.map((item) => `
      <tr>
        <td>${item.name}</td>
        <td>${item.size}</td>
        <td>${item.start ?? 0}</td>
        <td>${item.end ?? item.start ?? 0}</td>
        <td>${item.definition}</td>
      </tr>
    `).join('');
  }

  function computeCurrentInput() {
    const { source, copybook } = splitSourceAndCopybook(sourceEl.value);
    const copybookText = (copybook || source || '').trim();
    const result = parserApi({ source: '', copybook: copybookText, mode: 'copybook-only' });

    totalValueEl.textContent = String(result.totalBytes ?? 0);
    copyValueEl.textContent = String(result.copyEntries?.length ?? 0);
    fieldValueEl.textContent = String(result.items?.length ?? 0);

    latestFieldItems = result.items || [];
    renderTable(latestFieldItems);

    outputEl.textContent = JSON.stringify({
      totalBytes: result.totalBytes,
      copyEntries: result.copyEntries,
      items: result.items
    }, null, 2);
  }

  async function handleDroppedFile(file) {
    if (!file) return;
    const text = await readTextFromBlob(file);
    sourceEl.value = text;
    computeCurrentInput();
  }

  if (copybookPanel) {
    ['dragenter', 'dragover'].forEach((eventName) => {
      copybookPanel.addEventListener(eventName, (event) => {
        event.preventDefault();
        copybookPanel.classList.add('dragging');
      });
    });

    ['dragleave', 'drop'].forEach((eventName) => {
      copybookPanel.addEventListener(eventName, (event) => {
        event.preventDefault();
        copybookPanel.classList.remove('dragging');
      });
    });

    copybookPanel.addEventListener('drop', (event) => {
      const file = event.dataTransfer?.files?.[0];
      handleDroppedFile(file);
    });
  }

  if (fieldFilterEl) {
    fieldFilterEl.addEventListener('input', () => {
      renderTable(latestFieldItems);
    });
  }

  const computeButton = document.getElementById('compute');
  const clearButton = document.getElementById('clearSource');
  const sampleButton = document.getElementById('loadSample');
  const openButton = document.getElementById('openFile');

  if (computeButton) {
    computeButton.type = 'button';
    computeButton.onclick = computeCurrentInput;
  }

  if (clearButton) {
    clearButton.type = 'button';
    clearButton.onclick = () => {
      sourceEl.value = '';
      computeCurrentInput();
    };
  }

  if (sampleButton) {
    sampleButton.type = 'button';
    sampleButton.onclick = () => {
      sourceEl.value = `01 MAIN-REC.\n   03 V1 PIC X(2).\n   COPY SUBREC.\n   03 V3 PIC 9(4).\n=== COPYBOOK ===\n01 SUBREC.\n   03 SUB-A PIC X(5).\n   03 SUB-B PIC 9(4) COMP-3.`;
      computeCurrentInput();
    };
  }

  if (openButton) {
    openButton.type = 'button';
    openButton.onclick = () => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.cob,.cpy,.txt,.dat,.bin';
      input.style.position = 'fixed';
      input.style.left = '-9999px';
      input.style.top = '-9999px';
      input.onchange = async (event) => {
        const [file] = event.target.files || [];
        if (!file) return;
        const nextText = await readTextFromBlob(file);
        sourceEl.value = nextText;
        computeCurrentInput();
      };
      document.body.appendChild(input);
      input.click();
      input.remove();
    };
  }

  computeCurrentInput();
}());

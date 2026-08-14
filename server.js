import http from 'node:http';
import { readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCobolLength, calculateRecordLength } from './lib/cobol-length.js';

const __dirname = fileURLToPath(new URL('.', import.meta.url));

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml'
};

const html = `<!DOCTYPE html>
<html lang="zh-Hant">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>COBOL COPY 記?長度計算工具</title>
    <style>
      :root {
        color-scheme: light;
        --bg: #f3f6fb;
        --panel: #ffffff;
        --accent: #1d4ed8;
        --muted: #5b6475;
        --border: #dfe7f5;
        --ok: #0f766e;
        --warn: #b45309;
      }
      body { font-family: Segoe UI, sans-serif; background: var(--bg); margin: 0; color: #1f2937; }
      .wrap { max-width: 1200px; margin: 40px auto; padding: 0 20px 32px; }
      h1 { margin-bottom: 8px; }
      .sub { color: var(--muted); margin-bottom: 20px; }
      .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; }
      .panel { background: var(--panel); border: 1px solid var(--border); border-radius: 14px; padding: 18px; box-shadow: 0 6px 16px rgba(15, 23, 42, 0.06); }
      textarea { width: 100%; box-sizing: border-box; min-height: 240px; resize: vertical; font-family: Consolas, monospace; font-size: 13px; }
      button { background: var(--accent); color: white; border: none; border-radius: 10px; padding: 12px 18px; font-size: 15px; cursor: pointer; }
      .secondary { background: var(--ok); }
      .warning { background: var(--warn); }
      .drop-zone { border: 2px dashed #bfdbfe; background: #f8fbff; }
      .drop-zone.dragging { border-color: var(--accent); background: #eef4ff; }
      .result { margin-top: 18px; padding: 18px; background: #f8fafc; border: 1px solid var(--border); border-radius: 12px; }
      .stat { display: flex; gap: 12px; flex-wrap: wrap; margin: 10px 0 16px; }
      .chip { background: #eef2ff; color: #312e81; border-radius: 999px; padding: 6px 10px; font-size: 12px; }
      .summary-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; margin-bottom: 12px; }
      .mini-card { background: white; border: 1px solid var(--border); border-radius: 10px; padding: 12px; }
      .mini-card strong { display: block; font-size: 12px; color: var(--muted); margin-bottom: 6px; }
      .mini-card .value { font-size: 28px; font-weight: 700; }
      ul { margin: 0; padding-left: 18px; }
      li { margin-bottom: 6px; }
      .offset-table { width: 100%; border-collapse: collapse; margin-top: 12px; }
      .offset-table th, .offset-table td { border: 1px solid var(--border); padding: 8px 10px; text-align: left; font-size: 12px; }
      .offset-table th { background: #eef2ff; }
      pre { white-space: pre-wrap; background: #0f172a; color: #e2e8f0; padding: 12px; border-radius: 10px; overflow: auto; }
      @media (max-width: 800px) { .grid { grid-template-columns: 1fr; } }
    </style>
  </head>
  <body>
    <div class="wrap">
      <h1>COBOL COPY 記?長度計算工具</h1>
      <div class="sub">支援 COPY 引入、OCCURS、PIC/USAGE、COMP-3 等條件，快速估算 RECORD 長度。</div>

      <div class="grid">
        <div class="panel">
          <h3>主?案（Source COBOL）</h3>
          <textarea id="source">01 MAIN-REC.
   03 V1 PIC X(2).
   COPY SUBREC.
   03 V3 PIC 9(4).
</textarea>
          <div style="margin-top: 10px; display: flex; gap: 10px;">
            <button id="clearSource" class="warning">清空主?案</button>
          </div>
        </div>
        <div class="panel drop-zone" id="copybookPanel">
          <h3>COPYBOOK</h3>
          <textarea id="copybook">01 SUBREC.
   03 SUB-A PIC X(5).
   03 SUB-B PIC 9(4) COMP-3.
</textarea>
          <div style="margin-top: 10px; display: flex; gap: 10px; flex-wrap: wrap;">
            <button id="clearCopybook" class="warning">清空 COPYBOOK</button>
            <button id="loadRdbm" class="secondary">載入 RDBM091</button>
          </div>
          <div style="margin-top: 8px; color: var(--muted); font-size: 12px;">?曳 .cob / .cpy / .txt ?案到此區域即可直接填入 COPYBOOK</div>
        </div>
      </div>

      <div style="margin-top: 18px; display: flex; gap: 12px; align-items: center; flex-wrap: wrap;">
        <button id="compute">計算長度</button>
        <button id="sample" class="secondary">載入範例</button>
      </div>

      <div class="result">
        <h3>結果摘要</h3>
        <div class="stat">
          <span class="chip" id="total">總長度：0 byte</span>
          <span class="chip" id="copyCount">COPY: 0</span>
          <span class="chip" id="fieldCount">欄位: 0</span>
        </div>

        <div class="summary-grid">
          <div class="mini-card">
            <strong>實際總長度</strong>
            <div class="value" id="totalValue">0</div>
          </div>
          <div class="mini-card">
            <strong>COPY 引入數</strong>
            <div class="value" id="copyValue">0</div>
          </div>
          <div class="mini-card">
            <strong>主要欄位數</strong>
            <div class="value" id="fieldValue">0</div>
          </div>
        </div>

        <div style="margin-top: 12px;">
          <h4 style="margin-bottom: 8px;">COPY 明細</h4>
          <ul id="copyList"></ul>
        </div>

        <div style="margin-top: 16px;">
          <h4 style="margin-bottom: 8px;">欄位細目</h4>
          <table class="offset-table">
            <thead>
              <tr>
                <th>欄位</th>
                <th>大小</th>
                <th>起始位置</th>
                <th>結束位置</th>
                <th>定義</th>
              </tr>
            </thead>
            <tbody id="fieldTableBody"></tbody>
          </table>
        </div>

        <pre id="output" style="margin-top: 18px;">等待計算...</pre>
      </div>
    </div>

    <script type="module">
      import { parseCobolLength } from './lib/cobol-length.js';

      const sourceEl = document.getElementById('source');
      const copybookEl = document.getElementById('copybook');
      const copybookPanelEl = document.getElementById('copybookPanel');
      const outputEl = document.getElementById('output');
      const totalEl = document.getElementById('total');
      const copyCountEl = document.getElementById('copyCount');
      const fieldCountEl = document.getElementById('fieldCount');
      const totalValueEl = document.getElementById('totalValue');
      const copyValueEl = document.getElementById('copyValue');
      const fieldValueEl = document.getElementById('fieldValue');
      const copyListEl = document.getElementById('copyList');
      const fieldTableBodyEl = document.getElementById('fieldTableBody');

      function formatList(items, formatter) {
        if (!items || items.length === 0) {
          return '<li>無資料</li>';
        }
        return items.map(formatter).join('');
      }

      function compute() {
        const result = parseCobolLength({
          source: sourceEl.value,
          copybook: copybookEl.value
        });

        totalEl.textContent = `總長度：${result.totalBytes} byte`;
        copyCountEl.textContent = `COPY: ${result.copyEntries.length}`;
        fieldCountEl.textContent = `欄位: ${result.items.length}`;
        totalValueEl.textContent = result.totalBytes;
        copyValueEl.textContent = result.copyEntries.length;
        fieldValueEl.textContent = result.items.length;

        copyListEl.innerHTML = formatList(
          result.copyEntries,
          (entry) => `<li>${entry.name}: ${entry.status === 'resolved' ? `${entry.size} bytes` : 'missing'}</li>`
        );

        fieldTableBodyEl.innerHTML = (result.items || []).map((item) => `
          <tr>
            <td>${item.name}</td>
            <td>${item.size}</td>
            <td>${item.start ?? 0}</td>
            <td>${item.end ?? item.start ?? 0}</td>
            <td>${item.definition}</td>
          </tr>
        `).join('');

        outputEl.textContent = JSON.stringify({
          totalBytes: result.totalBytes,
          copyEntries: result.copyEntries,
          items: result.items
        }, null, 2);
      }

      async function handleDroppedFile(file) {
        if (!file) return;
        const text = await file.text();
        copybookEl.value = text;
        compute();
      }

      ['dragenter', 'dragover'].forEach((eventName) => {
        copybookPanelEl.addEventListener(eventName, (event) => {
          event.preventDefault();
          copybookPanelEl.classList.add('dragging');
        });
      });

      ['dragleave', 'drop'].forEach((eventName) => {
        copybookPanelEl.addEventListener(eventName, (event) => {
          event.preventDefault();
          copybookPanelEl.classList.remove('dragging');
        });
      });

      copybookPanelEl.addEventListener('drop', (event) => {
        const file = event.dataTransfer?.files?.[0];
        if (file) {
          handleDroppedFile(file);
        }
      });

      document.getElementById('compute').addEventListener('click', compute);
      document.getElementById('sample').addEventListener('click', () => {
        sourceEl.value = `01 MAIN-REC.\n   03 V1 PIC X(2).\n   COPY SUBREC.\n   03 V3 PIC 9(4).`;
        copybookEl.value = `01 SUBREC.\n   03 SUB-A PIC X(5).\n   03 SUB-B PIC 9(4) COMP-3.`;
        compute();
      });
      document.getElementById('clearSource').addEventListener('click', () => {
        sourceEl.value = '';
        compute();
      });
      document.getElementById('clearCopybook').addEventListener('click', () => {
        copybookEl.value = '';
        compute();
      });
      document.getElementById('loadRdbm').addEventListener('click', async () => {
        const response = await fetch('/RDBM091');
        const text = await response.text();
        copybookEl.value = text;
        sourceEl.value = text;
        compute();
      });

      compute();
    </script>
  </body>
</html>`;

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
    return;
  }

  if (req.method === 'POST' && req.url === '/api/calculate') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      try {
        const payload = JSON.parse(body || '{}');
        const result = parseCobolLength({
          source: payload.source || '',
          copybook: payload.copybook || ''
        });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(result));
      } catch (error) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message }));
      }
    });
    return;
  }

  const safePath = req.url && req.url !== '/' ? req.url.split('?')[0] : '/';
  if (safePath.startsWith('/public/')) {
    const fsPath = join(__dirname, safePath.replace(/^\/+/, ''));
    try {
      const data = readFileSync(fsPath);
      const ext = extname(fsPath).toLowerCase();
      res.writeHead(200, { 'Content-Type': mimeTypes[ext] || 'text/plain; charset=utf-8' });
      res.end(data);
      return;
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found');
});

const port = Number(process.env.PORT || 3000);
server.listen(port, () => {
  console.log(`COBOL COPY length tool running on http://localhost:${port}`);
});

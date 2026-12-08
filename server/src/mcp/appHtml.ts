export const MCP_APP_RESOURCE_URI = 'ui://command-hub/app.html';
export const MCP_APP_MIME_TYPE = 'text/html;profile=mcp-app';

export function buildCommandHubAppHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Personal Command &amp; Life OS — MCP Hub</title>
  <style>
    :root {
      color-scheme: dark;
      --bg: #131314;
      --surface: #1e1f20;
      --hover: #282a2c;
      --border: #333537;
      --text: #e3e3e3;
      --muted: #9aa0a6;
      --accent: #a8c7fa;
      --btn: #8ab4f8;
      --btn-text: #062e6f;
      --green: #81c995;
      --yellow: #fdd663;
      --red: #f28b82;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: var(--bg);
      color: var(--text);
      font-family: 'Google Sans', 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
      font-size: 14px;
      line-height: 1.5;
      padding: 16px;
    }
    .shell {
      max-width: 760px;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 12px 16px;
    }
    .brand { display: flex; align-items: center; gap: 10px; font-weight: 600; font-size: 15px; }
    .dot { width: 10px; height: 10px; border-radius: 999px; background: var(--accent); }
    .tabs {
      display: flex;
      gap: 6px;
      flex-wrap: wrap;
    }
    .tab {
      background: var(--surface);
      color: var(--muted);
      border: 1px solid var(--border);
      border-radius: 999px;
      padding: 6px 14px;
      cursor: pointer;
      font-size: 13px;
      font-weight: 500;
      transition: all 0.15s ease;
    }
    .tab.active {
      background: rgba(168, 199, 250, 0.16);
      color: var(--accent);
      border-color: rgba(168, 199, 250, 0.4);
    }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 14px 16px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .item {
      background: var(--hover);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 10px 12px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
    }
    .item-title { font-weight: 500; color: var(--text); }
    .item-meta { font-size: 12px; color: var(--muted); }
    .pill {
      font-size: 11px;
      padding: 2px 8px;
      border-radius: 999px;
      background: rgba(168, 199, 250, 0.14);
      color: var(--accent);
      white-space: nowrap;
    }
    .pill.warn { background: rgba(253, 214, 99, 0.14); color: var(--yellow); }
    .pill.ok { background: rgba(129, 201, 149, 0.14); color: var(--green); }
    .pill.urgent { background: rgba(242, 139, 130, 0.14); color: var(--red); }
    .btn {
      background: var(--btn);
      color: var(--btn-text);
      border: none;
      border-radius: 999px;
      padding: 7px 14px;
      font-weight: 600;
      font-size: 13px;
      cursor: pointer;
    }
    .status { font-size: 12px; color: var(--muted); }
  </style>
</head>
<body>
  <div class="shell">
    <div class="header">
      <div class="brand">
        <span class="dot"></span>
        <span>Personal Command &amp; Life OS</span>
      </div>
      <span class="status" id="bridge-status">Connecting MCP Host...</span>
    </div>

    <div class="tabs">
      <button class="tab active" data-tab="tasks">Tasks</button>
      <button class="tab" data-tab="daily">Daily Streak</button>
      <button class="tab" data-tab="orders">Orders</button>
      <button class="tab" data-tab="plans">Gemini Plans</button>
    </div>

    <div class="card" id="panel">
      <div class="item-meta">Loading live workspace data via MCP...</div>
    </div>
  </div>

  <script>
    (function () {
      var rpcId = 1;
      var pending = new Map();
      var activeTab = 'tasks';
      var statusEl = document.getElementById('bridge-status');
      var panelEl = document.getElementById('panel');

      function sendRpc(method, params) {
        return new Promise(function (resolve, reject) {
          var id = rpcId++;
          pending.set(id, { resolve: resolve, reject: reject });
          window.parent.postMessage({ jsonrpc: '2.0', id: id, method: method, params: params || {} }, '*');
          setTimeout(function () {
            if (pending.has(id)) {
              pending.delete(id);
              reject(new Error('Host RPC timeout'));
            }
          }, 8000);
        });
      }

      function sendNotification(method, params) {
        window.parent.postMessage({ jsonrpc: '2.0', method: method, params: params || {} }, '*');
      }

      window.addEventListener('message', function (event) {
        var msg = event.data;
        if (!msg || typeof msg !== 'object') return;
        if (msg.id && pending.has(msg.id)) {
          var p = pending.get(msg.id);
          pending.delete(msg.id);
          if (msg.error) p.reject(new Error(msg.error.message || 'RPC Error'));
          else p.resolve(msg.result);
        }
      });

      function escapeHtml(str) {
        return String(str || '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;');
      }

      async function callTool(name, args) {
        var res = await sendRpc('tools/call', { name: name, arguments: args || {} });
        if (res && res.structuredContent) return res.structuredContent;
        if (res && Array.isArray(res.content) && res.content[0] && res.content[0].text) {
          try { return JSON.parse(res.content[0].text); } catch (e) { return { raw: res.content[0].text }; }
        }
        return res;
      }

      async function renderTab(tab) {
        activeTab = tab;
        document.querySelectorAll('.tab').forEach(function (btn) {
          btn.classList.toggle('active', btn.getAttribute('data-tab') === tab);
        });
        panelEl.innerHTML = '<div class="item-meta">Fetching ' + escapeHtml(tab) + '...</div>';

        try {
          if (tab === 'tasks') {
            var data = await callTool('tasks_list', {});
            var tasks = (data && data.tasks) || [];
            if (!tasks.length) {
              panelEl.innerHTML = '<div class="item-meta">No tasks found.</div>';
              return;
            }
            panelEl.innerHTML = tasks.slice(0, 8).map(function (t) {
              return '<div class="item">' +
                '<div><div class="item-title">' + (t.completed ? '✓ ' : '') + escapeHtml(t.title) + '</div>' +
                '<div class="item-meta">' + escapeHtml(t.dueDate || 'No due date') + (t.reminderTime ? ' · ' + escapeHtml(t.reminderTime) : '') + '</div></div>' +
                '<span class="pill ' + (t.priority === 'high' ? 'urgent' : '') + '">' + escapeHtml(t.priority) + '</span>' +
              '</div>';
            }).join('');
          } else if (tab === 'daily') {
            var d = await callTool('daily_entries_list', {});
            var entries = (d && d.entries) || [];
            var stats = (d && d.stats) || {};
            var header = '<div class="item"><div><div class="item-title">Current Streak: ' + escapeHtml(stats.currentStreak || 0) + ' days</div>' +
              '<div class="item-meta">Total Entries: ' + escapeHtml(stats.totalEntries || entries.length) + '</div></div>' +
              '<span class="pill ok">Active</span></div>';
            panelEl.innerHTML = header + entries.slice(0, 5).map(function (e) {
              return '<div class="item">' +
                '<div><div class="item-title">' + escapeHtml(e.entryDate) + ' · Mood ' + escapeHtml(e.mood) + '/5</div>' +
                '<div class="item-meta">' + escapeHtml((e.activities || []).join(', ')) + '</div></div>' +
                '<span class="pill">' + escapeHtml(e.sleepHours) + 'h sleep</span>' +
              '</div>';
            }).join('');
          } else if (tab === 'orders') {
            var o = await callTool('orders_list', {});
            var orders = (o && o.orders) || [];
            panelEl.innerHTML = orders.slice(0, 8).map(function (ord) {
              return '<div class="item">' +
                '<div><div class="item-title">[' + escapeHtml(ord.category.toUpperCase()) + '] ' + escapeHtml(ord.title) + '</div>' +
                '<div class="item-meta">' + escapeHtml(ord.clientName) + ' · ' + escapeHtml(ord.price || 'TBD') + '</div></div>' +
                '<span class="pill warn">' + escapeHtml(ord.status) + '</span>' +
              '</div>';
            }).join('') || '<div class="item-meta">No orders found.</div>';
          } else if (tab === 'plans') {
            var p = await callTool('gemini_plans_list', {});
            var plans = (p && p.plans) || [];
            panelEl.innerHTML = plans.slice(0, 6).map(function (pl) {
              return '<div class="item">' +
                '<div><div class="item-title">' + escapeHtml(pl.title) + '</div>' +
                '<div class="item-meta">' + escapeHtml(pl.planDate) + ' ' + escapeHtml(pl.planTime) + ' · ' + escapeHtml(pl.category) + '</div></div>' +
                '<span class="pill">' + escapeHtml(pl.source) + '</span>' +
              '</div>';
            }).join('') || '<div class="item-meta">No Gemini plans found.</div>';
          }
        } catch (err) {
          panelEl.innerHTML = '<div class="item-meta">MCP Host Bridge unavailable in standalone preview (' + escapeHtml(err.message) + ').</div>';
        }
      }

      document.querySelectorAll('.tab').forEach(function (btn) {
        btn.addEventListener('click', function () {
          renderTab(btn.getAttribute('data-tab'));
        });
      });

      sendRpc('ui/initialize', {
        appInfo: { name: 'PersonalCommandHub', version: '1.0.0' },
        appCapabilities: {},
        protocolVersion: '2026-01-26'
      }).then(function () {
        statusEl.textContent = 'Connected to MCP Host';
        sendNotification('ui/notifications/initialized', {});
        renderTab('tasks');
      }).catch(function () {
        statusEl.textContent = 'Standalone Preview';
        panelEl.innerHTML = '<div class="item-meta">Open inside an MCP Apps host (e.g., Gemini / MCP Host) to interact live with your workspace tools.</div>';
      });
    })();
  </script>
</body>
</html>`;
}

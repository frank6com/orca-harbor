// High-craft IDE sidebar design system adapting seamlessly to Orca Dark & Light themes.

export const PANEL_CSS = `
  :root {
    --hb-bg: var(--orca-panel-background, var(--orca-background, #0d1017));
    --hb-surface: rgba(255, 255, 255, 0.032);
    --hb-surface-hover: rgba(255, 255, 255, 0.058);
    --hb-elevated: rgba(22, 27, 38, 0.85);
    --hb-input-bg: rgba(10, 13, 20, 0.65);
    --hb-fg: var(--orca-foreground, #f1f5f9);
    --hb-fg-secondary: #cbd5e1;
    --hb-muted: var(--orca-muted-foreground, #8b98ad);
    --hb-border: var(--orca-border, rgba(148, 163, 184, 0.15));
    --hb-border-strong: rgba(148, 163, 184, 0.28);

    --hb-accent: #3b82f6;
    --hb-accent-soft: rgba(59, 130, 246, 0.14);
    --hb-accent-border: rgba(59, 130, 246, 0.38);

    --hb-emerald: #10b981;
    --hb-emerald-soft: rgba(16, 185, 129, 0.13);
    --hb-emerald-border: rgba(16, 185, 129, 0.34);

    --hb-amber: #f59e0b;
    --hb-amber-soft: rgba(245, 158, 11, 0.13);
    --hb-amber-border: rgba(245, 158, 11, 0.35);

    --hb-danger: #ef4444;
    --hb-danger-soft: rgba(239, 68, 68, 0.12);
    --hb-danger-border: rgba(239, 68, 68, 0.32);

    --hb-radius-sm: 6px;
    --hb-radius-md: 9px;
    --hb-radius-lg: 12px;
    --hb-mono: "JetBrains Mono", "SFMono-Regular", ui-monospace, Menlo, Consolas, monospace;
    --hb-sans: -apple-system, BlinkMacSystemFont, "Inter", "PingFang SC", "Segoe UI", sans-serif;
  }

  html.light {
    --hb-bg: var(--orca-panel-background, var(--orca-background, #f8fafc));
    --hb-surface: rgba(15, 23, 42, 0.028);
    --hb-surface-hover: rgba(15, 23, 42, 0.055);
    --hb-elevated: #ffffff;
    --hb-input-bg: #ffffff;
    --hb-fg: var(--orca-foreground, #0f172a);
    --hb-fg-secondary: #334155;
    --hb-muted: var(--orca-muted-foreground, #64748b);
    --hb-border: var(--orca-border, rgba(15, 23, 42, 0.11));
    --hb-border-strong: rgba(15, 23, 42, 0.22);
  }

  * { box-sizing: border-box; }

  ::-webkit-scrollbar { width: 6px; height: 6px; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb { background: var(--hb-border-strong); border-radius: 99px; }

  body {
    margin: 0;
    padding: 0;
    font-family: var(--hb-sans);
    font-size: 12.5px;
    line-height: 1.45;
    color: var(--hb-fg);
    background: var(--hb-bg);
    -webkit-font-smoothing: antialiased;
    overflow-x: hidden;
  }

  .hb-shell {
    display: flex;
    flex-direction: column;
    min-height: 100vh;
  }

  /* Persistent Top Workspace Bar */
  .hb-header {
    position: sticky;
    top: 0;
    z-index: 20;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 9px 12px;
    background: var(--hb-bg);
    border-bottom: 1px solid var(--hb-border);
    backdrop-filter: blur(10px);
  }

  .hb-brand-left {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    flex: 1;
  }

  .hb-logo-mark {
    width: 24px;
    height: 24px;
    border-radius: 6px;
    background: linear-gradient(135deg, rgba(59, 130, 246, 0.22), rgba(16, 185, 129, 0.18));
    border: 1px solid var(--hb-accent-border);
    color: var(--hb-accent);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .hb-ws-picker-wrap {
    display: flex;
    flex-direction: column;
    min-width: 0;
    flex: 1;
  }

  .hb-ws-select {
    appearance: none;
    background: transparent;
    border: none;
    color: var(--hb-fg);
    font-family: var(--hb-sans);
    font-size: 13px;
    font-weight: 650;
    padding: 0 14px 0 0;
    cursor: pointer;
    text-overflow: ellipsis;
    overflow: hidden;
    white-space: nowrap;
    max-width: 100%;
  }
  .hb-ws-select:focus-visible { outline: 1px solid var(--hb-accent); border-radius: 4px; }

  .hb-ws-path {
    font-family: var(--hb-mono);
    font-size: 10px;
    color: var(--hb-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .hb-header-actions {
    display: flex;
    align-items: center;
    gap: 5px;
    flex-shrink: 0;
  }

  .hb-status-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    display: inline-block;
    flex-shrink: 0;
  }
  .hb-status-dot.ready { background: var(--hb-emerald); box-shadow: 0 0 8px rgba(16, 185, 129, 0.55); }
  .hb-status-dot.setup { background: var(--hb-amber); box-shadow: 0 0 8px rgba(245, 158, 11, 0.5); }

  /* Buttons */
  .hb-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    font-family: var(--hb-sans);
    font-size: 12px;
    font-weight: 550;
    padding: 6px 11px;
    border-radius: var(--hb-radius-sm);
    border: 1px solid var(--hb-border);
    background: var(--hb-surface);
    color: var(--hb-fg);
    cursor: pointer;
    transition: background 140ms ease, border-color 140ms ease, transform 90ms ease;
    white-space: nowrap;
  }
  .hb-btn:hover:not(:disabled) {
    background: var(--hb-surface-hover);
    border-color: var(--hb-border-strong);
  }
  .hb-btn:active:not(:disabled) { transform: translateY(0.5px); }
  .hb-btn:disabled { opacity: 0.5; cursor: not-allowed; }
  .hb-btn:focus-visible { outline: 2px solid var(--hb-accent); outline-offset: 1px; }

  .hb-btn-xs { padding: 4px 8px; font-size: 11px; gap: 4px; }
  .hb-btn-icon { padding: 5px 7px; }
  .hb-btn-block { width: 100%; padding: 9px 14px; font-size: 12.5px; font-weight: 600; }

  .hb-btn-primary {
    background: var(--hb-accent);
    border-color: var(--hb-accent);
    color: #ffffff;
  }
  .hb-btn-primary:hover:not(:disabled) {
    background: #2563eb;
    border-color: #2563eb;
  }

  .hb-btn-emerald {
    background: var(--hb-emerald);
    border-color: var(--hb-emerald);
    color: #052e16;
    font-weight: 650;
  }
  .hb-btn-emerald:hover:not(:disabled) {
    background: #059669;
    border-color: #059669;
    color: #ffffff;
  }

  .hb-btn-danger {
    color: var(--hb-danger);
    border-color: var(--hb-danger-border);
    background: var(--hb-danger-soft);
  }

  @keyframes hb-spin { to { transform: rotate(360deg); } }
  .hb-spinning svg { animation: hb-spin 0.9s linear infinite; }

  /* Main body container */
  .hb-content {
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    flex: 1;
  }

  /* Toast / Banner */
  .hb-toast {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 11px;
    border-radius: var(--hb-radius-md);
    background: var(--hb-accent-soft);
    border: 1px solid var(--hb-accent-border);
    font-size: 11.5px;
  }

  /* Cards & Sections */
  .hb-card {
    background: var(--hb-surface);
    border: 1px solid var(--hb-border);
    border-radius: var(--hb-radius-lg);
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .hb-card-highlight {
    background: linear-gradient(180deg, rgba(59, 130, 246, 0.08) 0%, var(--hb-surface) 100%);
    border-color: var(--hb-accent-border);
  }

  .hb-section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .hb-section-title {
    font-size: 12px;
    font-weight: 650;
    color: var(--hb-fg);
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0;
  }

  .hb-section-sub {
    font-size: 11px;
    color: var(--hb-muted);
    margin: 0;
    line-height: 1.45;
  }

  /* Pills & Badges */
  .hb-pill-row {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }

  .hb-pill {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 10.5px;
    font-weight: 550;
    padding: 2px 7px;
    border-radius: 999px;
    border: 1px solid var(--hb-border);
    background: var(--hb-surface);
    color: var(--hb-fg-secondary);
    white-space: nowrap;
  }
  .hb-pill.mono { font-family: var(--hb-mono); font-size: 10px; }
  .hb-pill.emerald {
    background: var(--hb-emerald-soft);
    border-color: var(--hb-emerald-border);
    color: var(--hb-emerald);
  }
  .hb-pill.blue {
    background: var(--hb-accent-soft);
    border-color: var(--hb-accent-border);
    color: var(--hb-accent);
  }
  .hb-pill.amber {
    background: var(--hb-amber-soft);
    border-color: var(--hb-amber-border);
    color: var(--hb-amber);
  }
  .hb-pill.danger {
    background: var(--hb-danger-soft);
    border-color: var(--hb-danger-border);
    color: var(--hb-danger);
  }

  /* Form Controls */
  .hb-field {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .hb-label {
    font-size: 11px;
    font-weight: 600;
    color: var(--hb-muted);
  }
  .hb-input, .hb-select, .hb-textarea {
    width: 100%;
    font-family: var(--hb-sans);
    font-size: 12px;
    color: var(--hb-fg);
    background: var(--hb-input-bg);
    border: 1px solid var(--hb-border);
    border-radius: var(--hb-radius-sm);
    padding: 6px 9px;
    transition: border-color 140ms ease;
  }
  .hb-input.mono, .hb-textarea.mono { font-family: var(--hb-mono); font-size: 11.5px; }
  .hb-input:focus, .hb-select:focus, .hb-textarea:focus {
    outline: none;
    border-color: var(--hb-accent);
  }
  .hb-textarea { resize: vertical; min-height: 58px; }

  /* Mode Radio Cards (Onboarding Step 1) */
  .hb-mode-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 7px;
  }
  .hb-mode-card {
    border: 1px solid var(--hb-border);
    background: var(--hb-input-bg);
    border-radius: var(--hb-radius-md);
    padding: 8px 9px;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    gap: 3px;
    text-align: left;
    transition: border-color 140ms ease, background 140ms ease;
  }
  .hb-mode-card:hover { border-color: var(--hb-border-strong); }
  .hb-mode-card.active {
    border-color: var(--hb-accent);
    background: var(--hb-accent-soft);
  }
  .hb-mode-title { font-size: 11.5px; font-weight: 650; color: var(--hb-fg); }
  .hb-mode-desc { font-size: 10.5px; color: var(--hb-muted); line-height: 1.35; }

  /* Auto-Discovered Sub-Repo Checklist (Onboarding Step 2) */
  .hb-subrepo-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
    max-height: 290px;
    overflow-y: auto;
    padding-right: 2px;
  }
  .hb-subrepo-item {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 8px 9px;
    border-radius: var(--hb-radius-md);
    border: 1px solid var(--hb-border);
    background: var(--hb-input-bg);
    cursor: pointer;
    transition: border-color 130ms ease;
  }
  .hb-subrepo-item:hover { border-color: var(--hb-border-strong); }
  .hb-subrepo-item.checked { border-color: rgba(59, 130, 246, 0.34); }
  .hb-subrepo-item input[type="checkbox"] {
    margin-top: 2px;
    accent-color: var(--hb-accent);
    cursor: pointer;
  }
  .hb-subrepo-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .hb-subrepo-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
  .hb-subrepo-name { font-size: 12px; font-weight: 650; color: var(--hb-fg); }
  .hb-subrepo-slug {
    font-family: var(--hb-mono);
    font-size: 10.5px;
    color: var(--hb-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .hb-subrepo-role { font-size: 10.5px; color: var(--hb-fg-secondary); line-height: 1.35; }

  /* Active Console: Compact Metric Strip + Segmented Tabs */
  .hb-action-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    flex-wrap: wrap;
  }

  .hb-metrics-row {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 6px;
  }
  .hb-metric {
    padding: 7px 8px;
    border-radius: var(--hb-radius-md);
    border: 1px solid var(--hb-border);
    background: var(--hb-surface);
    display: flex;
    flex-direction: column;
    gap: 1px;
  }
  .hb-metric.warn { border-color: var(--hb-amber-border); background: var(--hb-amber-soft); }
  .hb-metric.ok { border-color: var(--hb-emerald-border); background: var(--hb-emerald-soft); }
  .hb-metric-val { font-family: var(--hb-mono); font-size: 15px; font-weight: 700; color: var(--hb-fg); }
  .hb-metric-lbl { font-size: 10px; color: var(--hb-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

  .hb-seg-tabs {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 3px;
    padding: 3px;
    border-radius: var(--hb-radius-md);
    background: var(--hb-surface);
    border: 1px solid var(--hb-border);
  }
  .hb-seg-tab {
    border: none;
    background: transparent;
    color: var(--hb-muted);
    font-family: var(--hb-sans);
    font-size: 11.5px;
    font-weight: 600;
    padding: 6px 6px;
    border-radius: 6px;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    transition: background 130ms ease, color 130ms ease;
    white-space: nowrap;
  }
  .hb-seg-tab:hover { color: var(--hb-fg); }
  .hb-seg-tab.active {
    background: var(--hb-elevated);
    color: var(--hb-fg);
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.22);
  }
  .hb-tab-count {
    font-family: var(--hb-mono);
    font-size: 9.5px;
    padding: 0 5px;
    border-radius: 99px;
    background: var(--hb-amber);
    color: #0f172a;
    font-weight: 700;
  }

  /* Source Connection & Auto-Pilot Bar */
  .hb-source-card {
    padding: 10px 11px;
    border-radius: var(--hb-radius-lg);
    border: 1px solid var(--hb-border);
    background: var(--hb-surface);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .hb-source-card.needs-auth {
    border-color: var(--hb-amber-border);
    background: linear-gradient(180deg, rgba(245, 158, 11, 0.09) 0%, var(--hb-surface) 100%);
  }

  .hb-autopilot-toggle {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 4px 9px;
    border-radius: 999px;
    border: 1px solid var(--hb-border);
    background: var(--hb-input-bg);
    font-size: 11px;
    font-weight: 600;
    color: var(--hb-fg-secondary);
    cursor: pointer;
    white-space: nowrap;
    flex-shrink: 0;
    transition: border-color 140ms, background 140ms;
  }
  .hb-autopilot-toggle.on {
    border-color: var(--hb-emerald-border);
    background: var(--hb-emerald-soft);
    color: var(--hb-emerald);
  }

  /* Dynamic Ordered Pipeline Step Chain (Adapts to ANY number & order of user steps!) */
  .hb-stepper {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 5px;
    padding: 7px 8px;
    border-radius: var(--hb-radius-md);
    background: var(--hb-input-bg);
    border: 1px solid var(--hb-border);
  }
  .hb-step-sep {
    color: var(--hb-muted);
    font-size: 10px;
    opacity: 0.65;
    user-select: none;
  }
  .hb-step {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 4px 7px;
    border-radius: 6px;
    font-size: 10.5px;
    line-height: 1.25;
    color: var(--hb-muted);
    border: 1px solid var(--hb-border);
    background: rgba(255, 255, 255, 0.02);
  }
  .hb-step-num {
    font-family: var(--hb-mono);
    font-size: 9.5px;
    font-weight: 700;
    width: 15px;
    height: 15px;
    border-radius: 50%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: rgba(148, 163, 184, 0.16);
    color: var(--hb-muted);
    flex-shrink: 0;
  }
  .hb-step-exec {
    font-family: var(--hb-mono);
    font-size: 9.5px;
    opacity: 0.78;
  }
  .hb-step.done {
    color: var(--hb-emerald);
    border-color: var(--hb-emerald-border);
  }
  .hb-step.done .hb-step-num {
    background: var(--hb-emerald-soft);
    color: var(--hb-emerald);
  }
  .hb-step.active {
    background: var(--hb-accent-soft);
    border-color: var(--hb-accent-border);
    color: var(--hb-fg);
    font-weight: 650;
  }
  .hb-step.active .hb-step-num {
    background: var(--hb-accent);
    color: #fff;
  }
  .hb-step.gate {
    background: var(--hb-amber-soft);
    border-color: var(--hb-amber-border);
    color: var(--hb-fg);
    font-weight: 650;
  }
  .hb-step.gate .hb-step-num {
    background: var(--hb-amber);
    color: #0f172a;
  }

  /* Open Issues Inbox Row */
  .hb-issue-row {
    padding: 9px 10px;
    border-radius: var(--hb-radius-md);
    border: 1px solid var(--hb-border);
    background: var(--hb-input-bg);
    display: flex;
    flex-direction: column;
    gap: 6px;
    transition: border-color 130ms ease;
  }
  .hb-issue-row:hover { border-color: var(--hb-border-strong); }

  /* Interactive Sub-Repo Target Chips at Gate */
  .hb-repo-chip-grid {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }
  .hb-repo-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px 8px;
    border-radius: 6px;
    border: 1px solid var(--hb-border);
    background: var(--hb-input-bg);
    font-family: var(--hb-mono);
    font-size: 10.5px;
    color: var(--hb-muted);
    cursor: pointer;
    user-select: none;
  }
  .hb-repo-chip input {
    margin: 0;
    accent-color: var(--hb-accent);
    cursor: pointer;
  }
  .hb-repo-chip.checked {
    border-color: var(--hb-accent-border);
    background: var(--hb-accent-soft);
    color: var(--hb-fg);
    font-weight: 600;
  }

  /* Repo Matrix Cards */
  .hb-repo-card {
    padding: 9px 10px;
    border-radius: var(--hb-radius-md);
    border: 1px solid var(--hb-border);
    background: var(--hb-surface);
    display: flex;
    flex-direction: column;
    gap: 7px;
  }
  .hb-repo-card:hover { border-color: var(--hb-border-strong); }
  .hb-repo-links {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-wrap: wrap;
  }

  /* Dual-Track Split Box */
  .hb-track-box {
    padding: 8px 9px;
    border-radius: var(--hb-radius-sm);
    border: 1px solid var(--hb-border);
    background: var(--hb-input-bg);
    font-size: 11.5px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .hb-empty-box {
    padding: 20px 14px;
    border-radius: var(--hb-radius-lg);
    border: 1px dashed var(--hb-border-strong);
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
  }

  .hb-row-between { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .hb-row-wrap { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }

  details.hb-disclosure {
    border: 1px solid var(--hb-border);
    border-radius: var(--hb-radius-md);
    background: var(--hb-surface);
    padding: 8px 10px;
  }
  details.hb-disclosure > summary {
    cursor: pointer;
    font-size: 11.5px;
    font-weight: 600;
    color: var(--hb-fg-secondary);
    list-style: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  details.hb-disclosure[open] > summary { margin-bottom: 9px; color: var(--hb-fg); }

  /* Workflow Preset Selector Cards in Settings */
  .hb-preset-list {
    display: flex;
    flex-direction: column;
    gap: 7px;
  }
  .hb-preset-card {
    border: 1px solid var(--hb-border);
    background: var(--hb-input-bg);
    border-radius: var(--hb-radius-md);
    padding: 9px 10px;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    gap: 4px;
    text-align: left;
    transition: border-color 140ms ease, background 140ms ease;
  }
  .hb-preset-card:hover { border-color: var(--hb-border-strong); }
  .hb-preset-card.active {
    border-color: var(--hb-accent);
    background: var(--hb-accent-soft);
  }
  .hb-preset-flow {
    font-family: var(--hb-mono);
    font-size: 10px;
    color: var(--hb-accent);
    line-height: 1.4;
    word-break: break-word;
  }

  /* Role Slot Cards & Channel Switcher Pills */
  .hb-slot-card {
    padding: 9px 10px;
    border-radius: var(--hb-radius-md);
    border: 1px solid var(--hb-border);
    background: var(--hb-input-bg);
    display: flex;
    flex-direction: column;
    gap: 7px;
  }
  .hb-slot-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px;
  }
  .hb-im-tabs {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 4px;
  }
  .hb-im-tab {
    border: 1px solid var(--hb-border);
    background: var(--hb-input-bg);
    color: var(--hb-muted);
    font-family: var(--hb-sans);
    font-size: 11px;
    font-weight: 550;
    padding: 5px 3px;
    border-radius: var(--hb-radius-sm);
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    white-space: nowrap;
  }
  .hb-im-tab:hover { color: var(--hb-fg); border-color: var(--hb-border-strong); }
  .hb-im-tab.active {
    border-color: var(--hb-accent);
    background: var(--hb-accent-soft);
    color: var(--hb-fg);
  }
  .hb-mini-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--hb-border-strong);
    display: inline-block;
  }
  .hb-mini-dot.on { background: var(--hb-emerald); }
  .hb-mini-dot.cfg { background: var(--hb-accent); }

  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after { animation-duration: 0.01ms !important; transition-duration: 0.01ms !important; }
  }
`

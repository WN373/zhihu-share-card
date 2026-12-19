// ==UserScript==
// @name         知乎回答分享卡片生成器 (Zhihu Share Card)
// @namespace    https://github.com/WN373/zhihu-share-card
// @version      1.6.3
// @description  将知乎回答、专栏文章和小红书笔记制成分享卡片，支持图片压缩、原文二维码、复制和多格式图片导出。
// @author       WN373
// @homepageURL  https://github.com/WN373/zhihu-share-card
// @supportURL   https://github.com/WN373/zhihu-share-card/issues
// @match        https://www.zhihu.com/*
// @match        https://zhuanlan.zhihu.com/*
// @match        https://www.xiaohongshu.com/*
// @match        https://xiaohongshu.com/*
// @grant        GM_xmlhttpRequest
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_addStyle
// @grant        GM_registerMenuCommand
// @grant        GM_getResourceText
// @grant        GM_getResourceURL
// @grant        GM_setClipboard
// @connect      zhimg.com
// @connect      zhihu.com
// @connect      xhscdn.com
// @connect      xiaohongshu.com
// @require      https://cdn.jsdelivr.net/npm/modern-screenshot@4.6.0/dist/index.js
// @require      https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.min.js
// @resource     jpegJS https://cdn.jsdelivr.net/npm/@jsquash/jpeg@1.6.0/codec/enc/mozjpeg_enc.js
// @resource     jpegOptions https://cdn.jsdelivr.net/npm/@jsquash/jpeg@1.6.0/meta.js
// @resource     jpegWasm https://cdn.jsdelivr.net/npm/@jsquash/jpeg@1.6.0/codec/enc/mozjpeg_enc.wasm
// @resource     avifJS https://cdn.jsdelivr.net/npm/@jsquash/avif@2.1.1/codec/enc/avif_enc.js
// @resource     avifOptions https://cdn.jsdelivr.net/npm/@jsquash/avif@2.1.1/meta.js
// @resource     avifWasm https://cdn.jsdelivr.net/npm/@jsquash/avif@2.1.1/codec/enc/avif_enc.wasm
// @run-at       document-idle
// @license      MIT
// ==/UserScript==

(function () {
  'use strict';

  const isXhs = /^(www\.)?xiaohongshu\.com$/.test(location.hostname);
  const STORAGE_KEY = isXhs ? 'zsc_xhs_preferences_v1' : 'zsc_preferences_v1';
  const VALID_THEMES = new Set(['system', 'light', 'warm', 'dark', 'blue']);
  const FORMATS = { jpeg: 'JPEG', webp: 'WebP', avif: 'AVIF', png: 'PNG' };
  const DEFAULT_PREFS = {
    theme: 'system', // system | light | warm | dark | blue
    width: 600, // 480 | 600 | 720
    showTitle: true,
    showBodyImages: true,
    currentPhotoOnly: false,
    showAuthor: true,
    showMeta: true,
    showQr: true,
    showFrame: true,
    scale: isXhs ? 2 : 1.5,
    format: 'png',
  };

  const systemDarkMedia =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;

  function resolveTheme(theme) {
    if (theme === 'system') {
      return systemDarkMedia && systemDarkMedia.matches ? 'dark' : 'light';
    }
    return VALID_THEMES.has(theme) ? theme : 'light';
  }

  const imageDataUrlCache = new Map();

  // ---------------------------------------------------------------------------
  // Storage & Style Helpers (works both in Tampermonkey and standalone demo)
  // ---------------------------------------------------------------------------
  function loadPrefs() {
    try {
      const raw =
        typeof GM_getValue === 'function'
          ? GM_getValue(STORAGE_KEY, null)
          : localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_PREFS };
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      const merged = { ...DEFAULT_PREFS, ...parsed };
      if (!VALID_THEMES.has(merged.theme)) {
        merged.theme = DEFAULT_PREFS.theme;
      }
      if (!Object.hasOwn(FORMATS, merged.format)) merged.format = DEFAULT_PREFS.format;
      if (![1, 1.5, 2].includes(merged.scale)) merged.scale = DEFAULT_PREFS.scale;
      return merged;
    } catch {
      return { ...DEFAULT_PREFS };
    }
  }

  function savePrefs(prefs) {
    try {
      const serialized = JSON.stringify(prefs);
      if (typeof GM_setValue === 'function') {
        GM_setValue(STORAGE_KEY, serialized);
      } else {
        localStorage.setItem(STORAGE_KEY, serialized);
      }
    } catch {
      // ignore storage errors
    }
  }

  function injectCSS(css) {
    if (typeof GM_addStyle === 'function') {
      GM_addStyle(css);
    } else {
      const style = document.createElement('style');
      style.textContent = css;
      document.head.appendChild(style);
    }
  }

  // ---------------------------------------------------------------------------
  // Styles (strictly prefixed with zsc- to avoid colliding with Zhihu styles)
  // ---------------------------------------------------------------------------
  injectCSS(`
    .zsc-action-btn {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      margin-left: 12px;
      padding: 0 6px;
      height: 30px;
      border: none;
      background: transparent;
      color: #8590a6;
      font-size: 14px;
      white-space: nowrap;
      flex-shrink: 0;
      cursor: pointer;
      border-radius: 4px;
      transition: color 0.15s ease, background-color 0.15s ease;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Helvetica Neue", sans-serif;
    }
    .zsc-action-btn:hover {
      color: #1772f6;
      background: rgba(23, 114, 246, 0.08);
    }
    .zsc-action-btn svg {
      width: 15px;
      height: 15px;
      flex-shrink: 0;
    }

    .zsc-action-btn.zsc-xhs-action {
      margin: 0;
      color: var(--color-primary-label, #555);
      align-self: center;
      justify-content: center;
      border-radius: 16px;
    }
    .zsc-xhs-action svg { width: 21px; height: 21px; }
    .zsc-xhs-action:hover, .zsc-xhs-action:focus-visible {
      background: rgba(255, 36, 66, .08);
      color: #e82140;
    }
    .zsc-action-btn.zsc-xhs-menu {
      width: calc(100% - 24px);
      margin: 6px 12px;
      color: #e82140;
      background: #fff0f2;
      justify-content: center;
      border-radius: 16px;
    }

    /* Modal Backdrop */
    .zsc-modal-backdrop {
      position: fixed;
      inset: 0;
      z-index: 2147483645;
      background: rgba(15, 23, 42, 0.62);
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      box-sizing: border-box;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
    }

    .zsc-modal-shell {
      width: min(1160px, 100%);
      height: min(88vh, 860px);
      background: #f5f6f8;
      border-radius: 16px;
      box-shadow: 0 24px 64px rgba(0, 0, 0, 0.35);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      color: #1f2937;
    }

    .zsc-modal-header {
      height: 54px;
      padding: 0 20px;
      background: #ffffff;
      border-bottom: 1px solid #e5e7eb;
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-shrink: 0;
    }

    .zsc-modal-title {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 15px;
      font-weight: 600;
      color: #111827;
    }

    .zsc-view-tabs {
      display: inline-flex;
      background: #f3f4f6;
      padding: 3px;
      border-radius: 8px;
      gap: 2px;
    }

    .zsc-view-tab {
      border: none;
      background: transparent;
      color: #6b7280;
      font-size: 12px;
      font-weight: 500;
      padding: 5px 12px;
      border-radius: 6px;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .zsc-view-tab.active {
      background: #ffffff;
      color: #111827;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
    }

    .zsc-close-btn {
      width: 30px;
      height: 30px;
      border-radius: 8px;
      border: none;
      background: transparent;
      color: #6b7280;
      font-size: 20px;
      line-height: 1;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .zsc-close-btn:hover {
      background: #f3f4f6;
      color: #111827;
    }

    .zsc-modal-body {
      flex: 1;
      min-height: 0;
      display: flex;
      overflow: hidden;
    }

    /* Preview Canvas Stage */
    .zsc-stage {
      flex: 1;
      min-width: 0;
      overflow: auto;
      padding: 28px;
      display: flex;
      flex-direction: column;
      align-items: center;
      background:
        radial-gradient(circle at 1px 1px, rgba(148, 163, 184, 0.28) 1px, transparent 0);
      background-size: 20px 20px;
      background-color: #eef1f6;
    }

    .zsc-stage-hint {
      font-size: 12px;
      color: #64748b;
      margin-bottom: 14px;
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .zsc-copy-shortcut {
      font: inherit;
      font-weight: 600;
      color: #0964cf;
      border: 0;
      background: transparent;
      padding: 0;
      cursor: pointer;
    }
    .zsc-copy-shortcut:hover { text-decoration: underline; }

    .zsc-rendered-img-wrap {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 12px;
      max-width: 100%;
    }

    .zsc-rendered-img {
      max-width: 100%;
      height: auto;
      cursor: copy;
      user-select: all;
      -webkit-user-select: all;
      border-radius: 12px;
      box-shadow: 0 12px 36px rgba(15, 23, 42, 0.16);
      display: block;
    }
    .zsc-rendered-img:focus { outline: 2px solid #1772f6; outline-offset: 3px; }
    .zsc-rendered-img::selection { background: transparent; }

    /* Sidebar Controls */
    .zsc-sidebar {
      width: 296px;
      flex-shrink: 0;
      background: #ffffff;
      border-left: 1px solid #e5e7eb;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }

    .zsc-sidebar-scroll {
      flex: 1;
      overflow-y: auto;
      padding: 14px 16px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }

    .zsc-section-label {
      font-size: 12px;
      font-weight: 600;
      color: #6b7280;
      margin-bottom: 6px;
      letter-spacing: 0.02em;
    }

    .zsc-seg-group {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 6px;
    }
    .zsc-seg-group.cols-3 {
      grid-template-columns: repeat(3, 1fr);
    }

    .zsc-seg-btn {
      border: 1px solid #e5e7eb;
      background: #ffffff;
      color: #374151;
      border-radius: 8px;
      padding: 7px 8px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      transition: all 0.15s ease;
    }
    .zsc-seg-btn:hover {
      border-color: #cbd5e1;
      background: #f9fafb;
    }
    .zsc-seg-btn.active {
      border-color: #1772f6;
      background: #eff6ff;
      color: #1772f6;
    }
    .zsc-seg-btn:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }
    .zsc-themes {
      grid-template-columns: repeat(5, 1fr);
    }
    .zsc-themes .zsc-seg-btn {
      flex-direction: column;
      padding: 6px 0;
      gap: 4px;
    }
    .zsc-sizing { gap: 14px; }
    .zsc-sizing .zsc-seg-group { gap: 3px; }
    .zsc-sizing .zsc-seg-btn { padding: 6px 0; }
    .zsc-text-options {
      font-size: 13px;
      margin-top: auto;
    }
    .zsc-text-options summary {
      cursor: pointer;
      padding: 4px 0;
    }
    .zsc-text-options .zsc-seg-group {
      margin-top: 8px;
      gap: 8px 18px;
    }

    .zsc-swatch {
      width: 12px;
      height: 12px;
      border-radius: 999px;
      border: 1px solid rgba(0, 0, 0, 0.15);
      flex-shrink: 0;
    }

    .zsc-toggle-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .zsc-toggle-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 13px;
      color: #1f2937;
      cursor: pointer;
      user-select: none;
    }

    .zsc-toggle-row input {
      width: 16px;
      height: 16px;
      accent-color: #1772f6;
      cursor: pointer;
    }

    .zsc-switch {
      position: relative;
      flex: 0 0 54px;
      height: 26px;
    }
    .zsc-switch input[role="switch"] {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      margin: 0;
      opacity: 0;
    }
    .zsc-switch-track {
      display: flex;
      align-items: center;
      justify-content: space-between;
      box-sizing: border-box;
      height: 100%;
      padding: 0 8px 0 3px;
      border: 1px solid #94a3b8;
      border-radius: 999px;
      background: #e2e8f0;
      color: #334155;
      font-size: 12px;
      font-weight: 600;
      line-height: 1;
      pointer-events: none;
    }
    .zsc-switch-track::before {
      content: '';
      width: 18px;
      height: 18px;
      border-radius: 50%;
      background: currentColor;
    }
    .zsc-switch-track::after { content: '关'; }
    .zsc-switch input:checked + .zsc-switch-track {
      flex-direction: row-reverse;
      padding: 0 3px 0 8px;
      border-color: transparent;
      background: #0964cf;
      color: #fff;
    }
    .zsc-switch input:checked + .zsc-switch-track::after { content: '开'; }
    .zsc-switch input:focus-visible + .zsc-switch-track {
      outline: 2px solid #398bf6;
      outline-offset: 2px;
    }
    .zsc-toggle-row:has(input:disabled), .zsc-switch input:disabled { cursor: not-allowed; }
    .zsc-switch input:disabled + .zsc-switch-track {
      justify-content: center;
      padding: 0;
      background: transparent;
      color: #64748b;
      border: 1px dashed currentColor;
    }
    .zsc-switch input:disabled + .zsc-switch-track::before { display: none; }
    .zsc-switch input:disabled + .zsc-switch-track::after { content: '不可用'; }
    @media (forced-colors: active) {
      .zsc-switch-track::before { background: ButtonText; }
      .zsc-switch input + .zsc-switch-track { border-color: ButtonText; }
    }

    .zsc-sidebar-footer {
      padding: 10px 16px 12px;
      border-top: 1px solid #e5e7eb;
      display: flex;
      flex-shrink: 0;
      flex-direction: column;
      gap: 6px;
      background: #ffffff;
    }

    .zsc-image-actions {
      display: grid;
      grid-template-columns: auto 1fr 1.25fr;
      gap: 6px;
    }
    .zsc-image-actions.with-share {
      grid-template-columns: auto 1fr 1fr auto;
    }
    .zsc-image-actions select {
      font-size: 13px;
      border: 1px solid #94a3b8;
      border-radius: 8px;
      padding: 4px;
      color: inherit;
      background: inherit;
      cursor: pointer;
      color-scheme: light dark;
    }
    .zsc-image-actions option { background-color: Canvas; color: CanvasText; }
    .zsc-sidebar-footer button {
      box-sizing: border-box;
      height: 34px;
      padding: 0 6px;
      white-space: nowrap;
    }

    .zsc-btn-primary {
      width: 100%;
      border: none;
      border-radius: 9px;
      background: #1772f6;
      color: #ffffff;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      transition: background-color 0.15s ease, opacity 0.15s ease;
    }
    .zsc-btn-primary:hover {
      background: #0d62df;
    }
    .zsc-btn-primary:disabled {
      opacity: 0.6;
      cursor: wait;
    }

    .zsc-btn-secondary {
      width: 100%;
      border: 1px solid #d1d5db;
      border-radius: 9px;
      background: #ffffff;
      color: #1f2937;
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      transition: background-color 0.15s ease;
    }
    .zsc-btn-secondary:hover {
      background: #f9fafb;
    }

    .zsc-status-text {
      font-size: 12px;
      color: #6b7280;
      text-align: center;
      line-height: 1.5;
      overflow-wrap: anywhere;
    }
    .zsc-status-text:empty { display: none; }
    .zsc-status-text.success {
      color: #059669;
    }
    .zsc-status-text.error {
      color: #dc2626;
    }

    /* =========================================================================
       Renderable Share Card Styles
       ========================================================================= */
    .zsc-card-outer {
      box-sizing: border-box;
      transition: width 0.15s ease, padding 0.15s ease;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", "Microsoft YaHei", sans-serif;
      -webkit-font-smoothing: antialiased;
      text-rendering: optimizeLegibility;
      line-height: 1.75;
    }

    .zsc-card-outer.has-frame {
      padding: 28px;
      border-radius: 0;
    }
    .zsc-card-outer.no-frame {
      padding: 0;
    }

    .zsc-card {
      border-radius: 16px;
      padding: 28px 30px 24px;
      box-sizing: border-box;
      overflow: hidden;
      word-break: break-word;
    }
    .zsc-card-outer.no-frame .zsc-card {
      border-radius: 0;
      box-shadow: none !important;
    }

    /* Theme: Light */
    .zsc-theme-light.has-frame {
      background: linear-gradient(135deg, #e8eef7 0%, #f1f5f9 50%, #e6edf6 100%);
    }
    .zsc-theme-light .zsc-card {
      background: #ffffff;
      color: #1f2937;
      box-shadow: 0 12px 32px rgba(15, 23, 42, 0.08), 0 1px 2px rgba(15, 23, 42, 0.04);
      border: 1px solid rgba(15, 23, 42, 0.06);
    }
    .zsc-theme-light .zsc-card-title { color: #0f172a; }
    .zsc-theme-light .zsc-author-name { color: #111827; }
    .zsc-theme-light .zsc-author-bio,
    .zsc-theme-light .zsc-meta-row,
    .zsc-theme-light .zsc-footer-sub { color: #64748b; }
    .zsc-theme-light .zsc-divider { background: #e2e8f0; }
    .zsc-theme-light .zsc-body blockquote {
      border-left-color: #1772f6;
      background: #f8fafc;
      color: #475569;
    }
    .zsc-theme-light .zsc-body pre,
    .zsc-theme-light .zsc-body code {
      background: #f1f5f9;
      color: #0f172a;
    }
    .zsc-theme-light .zsc-quote-mark { color: rgba(23, 114, 246, 0.18); }

    /* Theme: Warm Paper */
    .zsc-theme-warm.has-frame {
      background: linear-gradient(135deg, #e9dfd1 0%, #f2ebe0 100%);
    }
    .zsc-theme-warm .zsc-card {
      background: #fbf8f1;
      color: #2c241b;
      box-shadow: 0 12px 32px rgba(72, 52, 28, 0.1);
      border: 1px solid rgba(120, 92, 56, 0.12);
    }
    .zsc-theme-warm .zsc-card-title { color: #1c150e; }
    .zsc-theme-warm .zsc-author-name { color: #2c241b; }
    .zsc-theme-warm .zsc-author-bio,
    .zsc-theme-warm .zsc-meta-row,
    .zsc-theme-warm .zsc-footer-sub { color: #7c6d5a; }
    .zsc-theme-warm .zsc-divider { background: #e6dccb; }
    .zsc-theme-warm .zsc-body blockquote {
      border-left-color: #b45309;
      background: #f4ede0;
      color: #57493a;
    }
    .zsc-theme-warm .zsc-body pre,
    .zsc-theme-warm .zsc-body code {
      background: #f2eadc;
      color: #2c241b;
    }
    .zsc-theme-warm .zsc-quote-mark { color: rgba(180, 83, 9, 0.2); }

    /* Theme: Dark */
    .zsc-theme-dark.has-frame {
      background: linear-gradient(135deg, #0f172a 0%, #1e293b 100%);
    }
    .zsc-theme-dark .zsc-card {
      background: #161b22;
      color: #e2e8f0;
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.45);
      border: 1px solid rgba(255, 255, 255, 0.08);
    }
    .zsc-theme-dark .zsc-card-title { color: #f8fafc; }
    .zsc-theme-dark .zsc-author-name { color: #f1f5f9; }
    .zsc-theme-dark .zsc-author-bio,
    .zsc-theme-dark .zsc-meta-row,
    .zsc-theme-dark .zsc-footer-sub { color: #94a3b8; }
    .zsc-theme-dark .zsc-divider { background: rgba(255, 255, 255, 0.1); }
    .zsc-theme-dark .zsc-body blockquote {
      border-left-color: #3b82f6;
      background: rgba(255, 255, 255, 0.04);
      color: #cbd5e1;
    }
    .zsc-theme-dark .zsc-body pre,
    .zsc-theme-dark .zsc-body code {
      background: #0d1117;
      color: #e2e8f0;
    }
    .zsc-theme-dark .zsc-quote-mark { color: rgba(59, 130, 246, 0.26); }

    /* Theme: Zhihu Blue Frame */
    .zsc-theme-blue.has-frame {
      background: linear-gradient(135deg, #1772f6 0%, #0ea5e9 100%);
    }
    .zsc-theme-blue .zsc-card {
      background: #ffffff;
      color: #1f2937;
      box-shadow: 0 18px 42px rgba(7, 52, 130, 0.28);
      border: none;
    }
    .zsc-theme-blue .zsc-card-title { color: #0f172a; }
    .zsc-theme-blue .zsc-author-name { color: #111827; }
    .zsc-theme-blue .zsc-author-bio,
    .zsc-theme-blue .zsc-meta-row,
    .zsc-theme-blue .zsc-footer-sub { color: #64748b; }
    .zsc-theme-blue .zsc-divider { background: #e2e8f0; }
    .zsc-theme-blue .zsc-body blockquote {
      border-left-color: #1772f6;
      background: #f0f7ff;
      color: #334155;
    }
    .zsc-theme-blue .zsc-body pre,
    .zsc-theme-blue .zsc-body code {
      background: #f1f5f9;
      color: #0f172a;
    }
    .zsc-theme-blue .zsc-quote-mark { color: rgba(23, 114, 246, 0.2); }

    /* Card Internal Layout */
    .zsc-brand-badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      font-weight: 600;
      color: #1772f6;
      margin-bottom: 12px;
      letter-spacing: 0.02em;
    }
    .zsc-theme-dark .zsc-brand-badge {
      color: #60a5fa;
    }
    .zsc-brand-dot {
      width: 7px;
      height: 7px;
      border-radius: 999px;
      background: currentColor;
    }
    .zsc-xhs .zsc-brand-badge { color: #e61e40; }
    .zsc-xhs.zsc-theme-dark .zsc-brand-badge { color: #ff8395; }
    .zsc-xhs-text { white-space: pre-wrap; overflow-wrap: anywhere; }
    .zsc-xhs-gallery {
      display: grid;
      align-items: center;
      gap: 8px;
    }
    .zsc-body .zsc-xhs-gallery img {
      margin: 0;
      width: 100%;
      min-width: 0;
      object-fit: contain;
    }
    .zsc-xhs-gallery + .zsc-xhs-text { margin-top: 16px; }
    .zsc-xhs .zsc-qr-box, .zsc-xhs .zsc-qr-box img {
      width: 96px;
      height: 96px;
    }
    .zsc-xhs .zsc-qr-box { box-sizing: content-box; }

    .zsc-card-title {
      font-size: 20px;
      font-weight: 700;
      line-height: 1.42;
      margin: 0 0 16px 0;
    }

    .zsc-author-row {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-bottom: 18px;
    }
    .zsc-author-avatar {
      width: 40px;
      height: 40px;
      border-radius: 50%;
      object-fit: cover;
      flex-shrink: 0;
      background: #e2e8f0;
    }
    .zsc-author-info {
      min-width: 0;
      flex: 1;
    }
    .zsc-author-name {
      font-size: 14px;
      font-weight: 600;
      line-height: 1.35;
    }
    .zsc-author-bio {
      font-size: 12px;
      line-height: 1.4;
      margin-top: 2px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .zsc-divider {
      height: 1px;
      margin: 0 0 18px 0;
      border: none;
    }

    .zsc-body {
      font-size: 15px;
      line-height: 1.8;
    }
    .zsc-body p {
      margin: 0 0 12px 0;
    }
    .zsc-body p:last-child {
      margin-bottom: 0;
    }
    .zsc-body h1, .zsc-body h2, .zsc-body h3, .zsc-body h4 {
      font-weight: 700;
      line-height: 1.45;
      margin: 18px 0 10px;
    }
    .zsc-body h2 { font-size: 17px; }
    .zsc-body h3 { font-size: 16px; }
    .zsc-body ul, .zsc-body ol {
      margin: 10px 0 14px;
      padding-left: 22px;
    }
    .zsc-body li {
      margin-bottom: 6px;
    }
    .zsc-body blockquote {
      margin: 14px 0;
      padding: 10px 14px;
      border-left: 3px solid #1772f6;
      border-radius: 0 8px 8px 0;
      font-size: 14px;
    }
    .zsc-body figure {
      margin: 14px 0;
      text-align: center;
    }
    .zsc-body figcaption {
      font-size: 12px;
      opacity: 0.7;
      margin-top: 6px;
    }
    .zsc-body img {
      max-width: 100%;
      height: auto;
      border-radius: 8px;
      display: block;
      margin: 10px auto;
    }
    .zsc-body img.ee_img,
    .zsc-body img[data-formula] {
      display: inline-block;
      margin: 0 2px;
      vertical-align: middle;
      border-radius: 0;
    }
    .zsc-body pre {
      padding: 12px 14px;
      border-radius: 8px;
      overflow-x: auto;
      font-size: 13px;
      line-height: 1.55;
      margin: 12px 0;
      white-space: pre-wrap;
      word-break: break-all;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    }
    .zsc-body code {
      padding: 2px 5px;
      border-radius: 4px;
      font-size: 13px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    }
    .zsc-body pre code {
      padding: 0;
      background: transparent !important;
    }
    .zsc-body a {
      color: #1772f6;
      text-decoration: none;
    }
    .zsc-theme-dark .zsc-body a {
      color: #60a5fa;
    }
    .zsc-body hr {
      border: none;
      height: 1px;
      background: currentColor;
      opacity: 0.14;
      margin: 16px 0;
    }

    /* Excerpt / Quote mode */
    .zsc-quote-wrap {
      position: relative;
      padding: 6px 0 4px 4px;
    }
    .zsc-quote-mark {
      font-family: Georgia, "Times New Roman", serif;
      font-size: 48px;
      line-height: 1;
      height: 28px;
      margin-bottom: 6px;
      user-select: none;
    }
    .zsc-quote-text {
      font-size: 16px;
      line-height: 1.85;
      white-space: pre-wrap;
    }

    .zsc-meta-row {
      margin-top: 18px;
      font-size: 12px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
    }

    .zsc-footer {
      margin-top: 20px;
      padding-top: 16px;
      border-top: 1px dashed rgba(148, 163, 184, 0.35);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
    }
    .zsc-footer-left {
      min-width: 0;
      flex: 1;
    }
    .zsc-footer-brand {
      font-size: 13px;
      font-weight: 600;
      margin-bottom: 3px;
    }
    .zsc-footer-sub {
      font-size: 11px;
      line-height: 1.4;
      word-break: break-all;
    }
    .zsc-qr-box {
      width: 68px;
      height: 68px;
      padding: 4px;
      background: #ffffff;
      border-radius: 8px;
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08);
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .zsc-qr-box img {
      width: 60px;
      height: 60px;
      display: block;
      image-rendering: pixelated;
    }

    @media (max-width: 820px) {
      .zsc-modal-body {
        flex-direction: column;
      }
      .zsc-sidebar {
        width: 100%;
        height: 46%;
        overflow-y: auto;
        border-left: none;
        border-top: 1px solid #e5e7eb;
      }
      .zsc-sidebar-scroll { flex: 1 0 110px; }
    }

    @media (prefers-color-scheme: dark) {
      .zsc-modal-backdrop {
        background: rgba(2, 6, 23, 0.72);
      }
      .zsc-modal-shell {
        background: #18181b;
        color: #e4e4e7;
      }
      .zsc-modal-header {
        background: #1f1f23;
        border-bottom-color: #2e2e36;
      }
      .zsc-modal-title {
        color: #f4f4f5;
      }
      .zsc-view-tabs {
        background: #27272a;
      }
      .zsc-view-tab {
        color: #a1a1aa;
      }
      .zsc-view-tab.active {
        background: #3f3f46;
        color: #ffffff;
      }
      .zsc-close-btn {
        color: #a1a1aa;
      }
      .zsc-close-btn:hover {
        background: #27272a;
        color: #ffffff;
      }
      .zsc-stage {
        background-color: #111318;
        background-image:
          radial-gradient(circle at 1px 1px, rgba(148, 163, 184, 0.16) 1px, transparent 0);
      }
      .zsc-stage-hint {
        color: #94a3b8;
      }
      .zsc-copy-shortcut { color: #93c5fd; }
      .zsc-sidebar {
        background: #1f1f23;
        border-left-color: #2e2e36;
      }
      .zsc-section-label {
        color: #a1a1aa;
      }
      .zsc-seg-btn {
        border-color: #3f3f46;
        background: #27272a;
        color: #e4e4e7;
      }
      .zsc-seg-btn:hover {
        border-color: #52525b;
        background: #2e2e36;
      }
      .zsc-seg-btn.active {
        border-color: #3b82f6;
        background: rgba(59, 130, 246, 0.18);
        color: #93c5fd;
      }
      .zsc-swatch {
        border-color: rgba(255, 255, 255, 0.22);
      }
      .zsc-toggle-row {
        color: #e4e4e7;
      }
      .zsc-switch-track {
        background: #323641;
        border-color: #788293;
        color: #e2e8f0;
      }
      .zsc-switch input:checked + .zsc-switch-track {
        background: #78baff;
        color: #10233e;
      }
      .zsc-switch input:disabled + .zsc-switch-track {
        background: transparent;
        color: #a1a1aa;
      }
      .zsc-sidebar-footer {
        border-top-color: #2e2e36;
        background: #1f1f23;
      }
      .zsc-btn-secondary {
        border-color: #3f3f46;
        background: #27272a;
        color: #e4e4e7;
      }
      .zsc-btn-secondary:hover {
        background: #32323a;
      }
      .zsc-status-text {
        color: #94a3b8;
      }
      .zsc-status-text.success {
        color: #34d399;
      }
      .zsc-status-text.error {
        color: #f87171;
      }
      @media (max-width: 820px) {
        .zsc-sidebar {
          border-top-color: #2e2e36;
        }
      }
    }
  `);

  // ---------------------------------------------------------------------------
  // Remote Image -> DataURL (CORS-free via GM_xmlhttpRequest)
  // ---------------------------------------------------------------------------
  function fetchAsDataUrl(url) {
    if (!url || url.startsWith('data:') || url.startsWith('blob:')) {
      return Promise.resolve(url);
    }
    if (imageDataUrlCache.has(url)) {
      return Promise.resolve(imageDataUrlCache.get(url));
    }

    return new Promise((resolve) => {
      if (typeof GM_xmlhttpRequest === 'function') {
        GM_xmlhttpRequest({
          method: 'GET',
          url,
          responseType: 'blob',
          timeout: 15000,
          onabort: () => resolve(url),
          headers: { Referer: isXhs ? 'https://www.xiaohongshu.com/' : 'https://www.zhihu.com/' },
          anonymous: isXhs,
          onload(res) {
            if (res.status >= 200 && res.status < 300 && res.response) {
              const reader = new FileReader();
              reader.onloadend = () => {
                const dataUrl = typeof reader.result === 'string' ? reader.result : url;
                imageDataUrlCache.set(url, dataUrl);
                resolve(dataUrl);
              };
              reader.onerror = () => resolve(url);
              reader.readAsDataURL(res.response);
            } else {
              resolve(url);
            }
          },
          onerror() {
            resolve(url);
          },
          ontimeout() {
            resolve(url);
          },
        });
      } else {
        fetch(url, { mode: 'cors' })
          .then((r) => (r.ok ? r.blob() : null))
          .then((blob) => {
            if (!blob) return resolve(url);
            const reader = new FileReader();
            reader.onloadend = () => {
              const dataUrl = typeof reader.result === 'string' ? reader.result : url;
              imageDataUrlCache.set(url, dataUrl);
              resolve(dataUrl);
            };
            reader.onerror = () => resolve(url);
            reader.readAsDataURL(blob);
          })
          .catch(() => resolve(url));
      }
    });
  }

  function imageUrls(img) {
    const candidates = [
      img.dataset.original,
      img.dataset.actualsrc,
      img.dataset.src,
      img.dataset.lazySrc,
      img.currentSrc,
      img.dataset.defaultWatermarkSrc,
      img.getAttribute('src'),
    ];
    for (const source of [img, ...(img.closest('picture')?.querySelectorAll('source') || [])]) {
      const set = source.dataset.srcset || source.getAttribute('srcset');
      if (set && !set.includes('data:')) {
        candidates.push(...set.split(',').map((item) => item.trim().split(/\s+/)[0]));
      }
    }
    const urls = new Set();
    for (const value of candidates) {
      if (!value) continue;
      try {
        const url = new URL(value.startsWith('//') ? 'https:' + value : value, document.baseURI);
        if (['https:', 'http:', 'blob:'].includes(url.protocol)) urls.add(url.href);
      } catch {
        // Skip malformed lazy-load attributes.
      }
    }
    // Keep embedded images, but prefer a real source over a lazy-load placeholder.
    return urls.size ? [...urls] : [...new Set(candidates.filter((v) => v?.startsWith('data:image/')))];
  }

  const imageTasks = new WeakMap();

  async function inlineImage(img) {
    const urls = img.dataset.zscUrls ? JSON.parse(img.dataset.zscUrls) : [img.src];
    img.removeAttribute('data-zsc-urls');
    for (const url of urls) {
      try {
        const src = await fetchAsDataUrl(url);
        if (src === url && /^https?:/.test(url)) continue;
        img.src = src;
        await img.decode();
        return;
      } catch {
        imageDataUrlCache.delete(url);
      }
    }
    // A cross-origin URL can appear in the live view but disappear during PNG
    // capture. For note photos, require a decoded inline image before exporting.
    if (isXhs && img.closest('.zsc-xhs-gallery')) {
      throw new Error('笔记配图加载失败，请检查图片权限，或关闭「包含笔记配图」。');
    }
    // The browser may still have access when the userscript request was denied.
    for (const url of urls) {
      img.src = url;
      try {
        await img.decode();
        return;
      } catch {
        // Try the next source.
      }
    }
  }

  function inlineAllImages(container) {
    return Promise.all(Array.from(container.querySelectorAll('img'), (img) => {
      // Live preview and immediate export can overlap.
      if (!imageTasks.has(img)) imageTasks.set(img, inlineImage(img));
      return imageTasks.get(img);
    }));
  }

  // ---------------------------------------------------------------------------
  // QR Code Generator (pure local SVG/DataURL via qrcode-generator)
  // ---------------------------------------------------------------------------
  function buildQrDataUrl(text) {
    try {
      if (typeof qrcode !== 'function') return '';
      const qr = qrcode(0, 'M');
      qr.addData(text);
      qr.make();
      return qr.createDataURL(4, 2);
    } catch {
      return '';
    }
  }

  // ---------------------------------------------------------------------------
  // Zhihu DOM Extraction (Questions, Answers, Feed Cards, Zhuanlan Articles)
  // ---------------------------------------------------------------------------
  function cleanText(el) {
    return el ? el.textContent.replace(/\s+/g, ' ').trim() : '';
  }

  function sanitizeBodyClone(sourceEl, range = null) {
    const clone = range ? range.cloneContents() : sourceEl.cloneNode(true);
    // currentSrc belongs to the live image and is lost when cloning.
    const originals = Array.from(sourceEl.querySelectorAll('img')).filter(
      (img) => !range || range.intersectsNode(img)
    );
    clone.querySelectorAll('img').forEach((img, i) => {
      const urls = imageUrls(originals[i] || img);
      if (!urls.length) return;
      // Discard site lazy-loading styles and attributes that can hide or replace the image.
      const clean = document.createElement('img');
      clean.alt = img.alt;
      if (img.matches('.ee_img, [data-formula]')) clean.className = 'ee_img';
      clean.dataset.zscUrls = JSON.stringify(urls);
      img.replaceWith(clean);
    });
    // Remove Zhihu UI clutter inside content
    const junkSelectors = [
      'script',
      'style',
      'noscript',
      'picture source',
      '.RichContent-collapsedText',
      '.ContentItem-more',
      '.LinkCard-backdrop',
      '.ZVideo-player',
      '.VPlayer',
      'button',
    ];
    junkSelectors.forEach((sel) => {
      clone.querySelectorAll(sel).forEach((n) => n.remove());
    });

    return clone;
  }

  function readBodyText(data) {
    // Read the full body independently of the selected quote and card settings.
    const body = data.bodyClone?.cloneNode(true);
    if (!body) return '';
    body.querySelectorAll('img, svg, video, audio, iframe, canvas, [hidden], [aria-hidden="true"]')
      .forEach((el) => el.remove());
    // innerText only preserves rendered line breaks on a connected element.
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-100000px;top:0;opacity:0;pointer-events:none';
    host.appendChild(body);
    document.body.appendChild(host);
    try {
      return host.innerText.replace(/\n{3,}/g, '\n\n').trim();
    } finally {
      host.remove();
    }
  }

  function buildPlainText(data, fields) {
    const selected = (key) => fields.includes(key) ? data[key] : '';
    return [
      selected('title'),
      [selected('authorName'), selected('authorBio')].filter(Boolean).join(' · '),
      fields.includes('body') ? readBodyText(data) : '',
      [selected('votes'), selected('timeText')].filter(Boolean).join(' · '),
      selected('url'),
    ].filter(Boolean).join('\n\n');
  }

  async function copyPlainText(text) {
    try {
      await navigator.clipboard.writeText(text);
    } catch (err) {
      if (typeof GM_setClipboard !== 'function') throw err;
      await GM_setClipboard(text, 'text');
    }
  }

  function extractExcerpt(bodyEl) {
    const selection = window.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return null;
    const range = selection.getRangeAt(0);
    if (!bodyEl.contains(range.commonAncestorContainer)) return null;
    const fragment = sanitizeBodyClone(bodyEl, range);
    if (fragment.querySelector('img')) return fragment;
    const text = selection.toString().trim();
    return text ? document.createTextNode(text) : null;
  }

  function extractZhihuData(rootEl) {
    const isArticlePage =
      location.hostname === 'zhuanlan.zhihu.com' ||
      rootEl.classList.contains('Post-Main') ||
      rootEl.classList.contains('ArticleItem');

    // 1. Title
    let title = '';
    const cardTitleEl =
      rootEl.querySelector('h2.ContentItem-title a') ||
      rootEl.querySelector('.ContentItem-title') ||
      rootEl.querySelector('.Post-Title');
    if (cardTitleEl) {
      title = cleanText(cardTitleEl);
    }
    if (!title) {
      const pageTitleEl =
        document.querySelector('h1.QuestionHeader-title') ||
        document.querySelector('h1.Post-Title') ||
        document.querySelector('meta[property="og:title"]');
      title = pageTitleEl
        ? pageTitleEl.getAttribute('content') || cleanText(pageTitleEl)
        : document.title.replace(/\s*-\s*知乎\s*$/, '');
    }
    // Zhihu may prepend unread counts to the page title.
    title = title.replace(
      /^\s*[(（]\s*\d+\+?\s*(?:封私信|条消息)(?:\s*[/／]\s*\d+\+?\s*(?:封私信|条消息))?\s*[)）]\s*/,
      ''
    );

    // 2. Author
    const authorEl =
      rootEl.querySelector('.AuthorInfo') || document.querySelector('.AuthorInfo');
    const authorName =
      cleanText(
        authorEl?.querySelector('.AuthorInfo-name .UserLink-link') ||
          authorEl?.querySelector('.AuthorInfo-name') ||
          rootEl.querySelector('meta[itemprop="name"]')
      ) || '知乎用户';
    const authorBio = cleanText(
      authorEl?.querySelector('.AuthorInfo-badgeText') ||
        authorEl?.querySelector('.AuthorInfo-detail')
    );
    const avatarImg =
      authorEl?.querySelector('img.AuthorInfo-avatar') ||
      authorEl?.querySelector('img.Avatar');
    const authorAvatar = avatarImg ? imageUrls(avatarImg)[0] || '' : '';

    // 3. Body DOM
    const bodyEl =
      rootEl.querySelector('.RichContent-inner') ||
      rootEl.querySelector('.Post-RichTextContainer') ||
      rootEl.querySelector('.RichText');
    const bodyClone = bodyEl ? sanitizeBodyClone(bodyEl) : null;

    // 4. Meta (Votes + Time)
    const voteSelector = 'button.VoteButton--up, button.VoteButton[aria-label^="赞同"]';
    const voteBtn = rootEl.querySelector(voteSelector) ||
      (isArticlePage ? document.querySelector(voteSelector) : null);
    const voteRaw = (cleanText(voteBtn) || voteBtn?.getAttribute('aria-label') || '')
      .replace(/[\u200b-\u200d\ufeff]/g, '').replace(/^赞同\s*/, '').trim();
    const votes = voteRaw ? `赞同 ${voteRaw}` : '';

    const timeEl =
      rootEl.querySelector('.ContentItem-time') ||
      document.querySelector('.ContentItem-time');
    const timeText = cleanText(timeEl);

    // 5. Canonical URL
    let url = '';
    // The author's profile URL may precede the answer's own metadata.
    const metaUrl = rootEl.querySelector(isArticlePage
      ? 'meta[itemprop="url"][content*="/p/"]'
      : 'meta[itemprop="url"][content*="/answer/"]');
    if (metaUrl && metaUrl.getAttribute('content')) {
      url = metaUrl.getAttribute('content');
    } else {
      const linkEl =
        rootEl.querySelector('.ContentItem-time a') ||
        rootEl.querySelector('h2.ContentItem-title a');
      if (linkEl && linkEl.href) {
        url = linkEl.href;
      }
    }
    if (!url) url = location.href;
    if (url.startsWith('//')) url = `https:${url}`;
    if (url.startsWith('/')) url = `${location.origin}${url}`;
    // Strip noisy query parameters for cleaner QR code
    try {
      const u = new URL(url);
      url = `${u.origin}${u.pathname}`;
    } catch {
      // keep raw
    }

    return {
      kind: isArticlePage ? '知乎专栏' : '知乎回答',
      title,
      authorName,
      authorBio,
      authorAvatar,
      bodyClone,
      votes,
      timeText,
      url,
      excerpt: bodyEl ? extractExcerpt(bodyEl) : null,
    };
  }

  // Xiaohongshu note detail, including the overlay opened from a feed.
  function xhsMediaUrl(value) {
    if (!value) return '';
    if (/^data:image\//i.test(value) || value.startsWith('blob:')) return value;
    try {
      const url = new URL(value, document.baseURI);
      if (!/^https?:$/.test(url.protocol) || !/(^|\.)(xhscdn|xiaohongshu)\.com$/.test(url.hostname)) return '';
      url.protocol = 'https:';
      return url.href;
    } catch {
      return '';
    }
  }

  function xhsPhotos(root) {
    const media = root.querySelector('.media-container, .note-slider') || root;
    const slides = Array.from(media.querySelectorAll('.swiper-slide'))
      .filter((slide) => !slide.closest('.comments-container, .comments, .note-item'));
    const photos = [];
    let current = 0;
    const seen = new Map();
    function addPhoto(candidates, active) {
      const urls = [...new Set(candidates.map(xhsMediaUrl).filter(Boolean))];
      if (!urls.length) return;
      if (!seen.has(urls[0])) {
        seen.set(urls[0], photos.length);
        photos.push(urls);
      }
      if (active) current = seen.get(urls[0]);
    }

    function backgroundUrl(el) {
      return el?.style.backgroundImage.match(/url\(["']?(.*?)["']?\)/)?.[1];
    }
    if (slides.length) {
      // Swiper can wrap the carousel with copies of its first and last slide.
      const active = slides.find((slide) => slide.classList.contains('swiper-slide-active'));
      const activeIndex = active?.dataset.swiperSlideIndex;
      for (const slide of slides) {
        if (slide.classList.contains('swiper-slide-duplicate')) continue;
        const img = slide.querySelector('img.note-slider-img') || slide.querySelector('img');
        const bg = slide.querySelector('[style*="background-image"]') || slide;
        addPhoto([...(img ? imageUrls(img) : []), backgroundUrl(bg), slide.querySelector('video')?.poster],
          slide === active || (activeIndex != null && slide.dataset.swiperSlideIndex === activeIndex));
      }
    } else {
      const video = media.querySelector('video');
      if (video) {
        const cover = media.querySelector('.xgplayer-poster, .player-poster, .video-cover');
        const img = cover?.matches('img') ? cover : cover?.querySelector('img');
        addPhoto([video.poster, backgroundUrl(cover), ...(img ? imageUrls(img) : [])]);
      } else {
        media.querySelectorAll('.note-slider-img, .media-container img, .note-slider img')
          .forEach((img) => addPhoto([...imageUrls(img), backgroundUrl(img)]));
      }
    }
    return { photos, current };
  }

  function xhsNoteUrl(root) {
    const path = location.pathname;
    const match = path.match(/^\/(?:explore|discovery\/item|search_result|user\/profile\/[^/]+)\/([\w-]+)\/?$/);
    const id = root.dataset.noteId || match?.[1];
    if (!id || !/^[\w-]+$/.test(id)) return '';
    const url = new URL('/explore/' + id, 'https://www.xiaohongshu.com');
    // Preserve the note access parameters, without forwarding unrelated tracking fields.
    if (match?.[1] === id) {
      const params = new URLSearchParams(location.search);
      for (const key of ['xsec_token', 'xsec_source']) {
        if (params.get(key)) url.searchParams.set(key, params.get(key));
      }
    }
    return url.href;
  }

  function extractXhsData(root) {
    const content = root.querySelector('.note-content') || root;
    const desc = content.querySelector('#detail-desc, .desc, .note-text');
    const author = root.querySelector('.author-wrapper .info, .author-container .info') ||
      root.querySelector('.author-wrapper, .author-container');
    const avatar = author?.querySelector('img');
    const likes = cleanText(root.querySelector('.interact-container .like-wrapper .count, .interactions .like-wrapper .count'));
    const bodyClone = document.createElement('div');
    bodyClone.className = 'zsc-xhs-text';
    if (desc) {
      // Keep line breaks and emoji labels without bringing the site's controls or styles into the card.
      const copy = desc.cloneNode(true);
      copy.querySelectorAll('button, script, style, [hidden]').forEach((el) => el.remove());
      copy.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
      copy.querySelectorAll('img').forEach((img) => img.replaceWith(img.alt || img.title || ''));
      copy.querySelectorAll('div, p').forEach((block) => block.append('\n'));
      bodyClone.textContent = copy.textContent.trim();
    }
    return {
      kind: '小红书笔记',
      title: cleanText(content.querySelector('#detail-title, .title')),
      authorName: cleanText(author?.querySelector('.username') || author?.querySelector('.name')) || '小红书用户',
      authorAvatar: avatar ? imageUrls(avatar).map(xhsMediaUrl).find(Boolean) : '',
      bodyClone,
      votes: /\d/.test(likes) ? '点赞 ' + likes : '',
      timeText: cleanText(content.querySelector('.date, time') || root.querySelector('.bottom-container .date')),
      url: xhsNoteUrl(root),
      excerpt: desc ? extractExcerpt(desc) : null,
      ...xhsPhotos(root),
    };
  }

  function makeGallery(data, prefs) {
    const gallery = document.createElement('div');
    gallery.className = 'zsc-xhs-gallery';
    const images = prefs.currentPhotoOnly ? [data.photos[data.current]] : data.photos;
    const columns = images.length === 1 ? 1 : images.length > 6 ? 3 : 2;
    gallery.style.gridTemplateColumns = 'repeat(' + columns + ', minmax(0, 1fr))';
    for (const urls of images) {
      const img = document.createElement('img');
      img.dataset.zscUrls = JSON.stringify(urls);
      img.alt = '笔记配图';
      gallery.appendChild(img);
    }
    return gallery;
  }

  // ---------------------------------------------------------------------------
  // Card DOM Builder
  // ---------------------------------------------------------------------------
  function createCardElement(data, prefs, mode) {
    const effectiveTheme = resolveTheme(prefs.theme);
    const outer = document.createElement('div');
    outer.className = `zsc-card-outer zsc-theme-${effectiveTheme} ${
      prefs.showFrame ? 'has-frame' : 'no-frame'
    }`;
    outer.style.width = `${prefs.width}px`;
    if (isXhs) outer.classList.add('zsc-xhs');

    const card = document.createElement('div');
    card.className = 'zsc-card';

    // Top badge
    const badge = document.createElement('div');
    badge.className = 'zsc-brand-badge';
    badge.innerHTML = `<span class="zsc-brand-dot"></span><span>${
      mode === 'excerpt' ? `${data.kind} · 摘录` : data.kind
    }</span>`;
    card.appendChild(badge);

    // Title
    if (prefs.showTitle && data.title) {
      const titleEl = document.createElement('h1');
      titleEl.className = 'zsc-card-title';
      titleEl.textContent = data.title;
      card.appendChild(titleEl);
    }

    // Author
    if (prefs.showAuthor) {
      const authorRow = document.createElement('div');
      authorRow.className = 'zsc-author-row';

      if (data.authorAvatar) {
        const avatar = document.createElement('img');
        avatar.className = 'zsc-author-avatar';
        avatar.src = data.authorAvatar;
        avatar.alt = data.authorName;
        authorRow.appendChild(avatar);
      }

      const info = document.createElement('div');
      info.className = 'zsc-author-info';

      const name = document.createElement('div');
      name.className = 'zsc-author-name';
      name.textContent = data.authorName;
      info.appendChild(name);

      if (data.authorBio) {
        const bio = document.createElement('div');
        bio.className = 'zsc-author-bio';
        bio.textContent = data.authorBio;
        info.appendChild(bio);
      }

      authorRow.appendChild(info);
      card.appendChild(authorRow);
    }

    if ((prefs.showTitle && data.title) || prefs.showAuthor) {
      const divider = document.createElement('hr');
      divider.className = 'zsc-divider';
      card.appendChild(divider);
    }

    // Content Body
    const body = document.createElement('div');
    body.className = 'zsc-body';

    if (mode === 'excerpt' && data.excerpt) {
      const quoteWrap = document.createElement('div');
      quoteWrap.className = 'zsc-quote-wrap';

      const mark = document.createElement('div');
      mark.className = 'zsc-quote-mark';
      mark.textContent = '“';
      quoteWrap.appendChild(mark);

      const text = document.createElement('div');
      text.className = 'zsc-quote-text';
      if (data.excerpt.nodeType === Node.DOCUMENT_FRAGMENT_NODE) {
        text.style.whiteSpace = 'normal';
      }
      text.appendChild(data.excerpt.cloneNode(true));
      quoteWrap.appendChild(text);

      body.appendChild(quoteWrap);
    } else if (data.bodyClone) {
      if (prefs.showBodyImages && data.photos?.length) {
        body.appendChild(makeGallery(data, prefs));
      }
      body.appendChild(data.bodyClone.cloneNode(true));
    } else {
      const empty = document.createElement('p');
      empty.textContent = '未提取到正文内容，请展开完整回答后再试。';
      body.appendChild(empty);
    }
    if (!prefs.showBodyImages) {
      body.querySelectorAll('img, picture, svg').forEach((el) => el.remove());
      body.querySelectorAll('figure, p').forEach((el) => {
        if (!el.textContent.trim() && !el.children.length) el.remove();
      });
    }
    card.appendChild(body);

    // Meta row (votes & time)
    if (prefs.showMeta && (data.votes || data.timeText)) {
      const metaRow = document.createElement('div');
      metaRow.className = 'zsc-meta-row';
      if (data.votes) {
        const v = document.createElement('span');
        v.textContent = data.votes;
        metaRow.appendChild(v);
      }
      if (data.timeText) {
        const t = document.createElement('span');
        t.textContent = data.timeText;
        metaRow.appendChild(t);
      }
      card.appendChild(metaRow);
    }

    // Footer + QR Code
    if (prefs.showQr && data.url) {
      const footer = document.createElement('div');
      footer.className = 'zsc-footer';

      const left = document.createElement('div');
      left.className = 'zsc-footer-left';

      const brand = document.createElement('div');
      brand.className = 'zsc-footer-brand';
      brand.textContent = isXhs ? '扫码查看小红书笔记' : '扫码阅读原文';
      left.appendChild(brand);

      const sub = document.createElement('div');
      sub.className = 'zsc-footer-sub';
      sub.textContent = isXhs ? data.url.split('?')[0] : data.url;
      left.appendChild(sub);

      footer.appendChild(left);

      const qrUrl = buildQrDataUrl(data.url);
      if (qrUrl) {
        const qrBox = document.createElement('div');
        qrBox.className = 'zsc-qr-box';
        const qrImg = document.createElement('img');
        qrImg.src = qrUrl;
        qrImg.alt = 'QR Code';
        qrBox.appendChild(qrImg);
        footer.appendChild(qrBox);
      }

      card.appendChild(footer);
    }

    outer.appendChild(card);
    return outer;
  }

  // ---------------------------------------------------------------------------
  // Render DOM -> image file
  // ---------------------------------------------------------------------------
  async function renderElementToBlob(cardEl, scale, format) {
    if (!window.modernScreenshot || typeof window.modernScreenshot.domToCanvas !== 'function') {
      throw new Error('渲染引擎 modern-screenshot 未加载，请检查网络或刷新页面。');
    }
    await inlineAllImages(cardEl);
    // Allow layout & decoded images to settle
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

    // Encode directly from the canvas. Decoding an intermediate PNG can fail
    // for very tall answers even when the canvas itself renders successfully.
    const canvas = await window.modernScreenshot.domToCanvas(cardEl, {
      scale,
      backgroundColor: format === 'png' ? null : '#fff',
      fetch: { requestInit: { mode: 'cors' } },
    });
    try {
      if (format === 'jpeg' || format === 'avif') {
        const ctx = canvas.getContext('2d');
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
        try {
          return await encodeInWorker(pixels, format);
        } catch {
          // Try native encoding if the manager or browser blocks the worker.
        }
      }
      const type = 'image/' + format;
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, type, 0.85));
      if (!blob) throw new Error('图片生成失败，请尝试降低导出倍率。');
      if (blob.type !== type) throw new Error('当前浏览器无法导出该格式，请改用 JPEG 或 PNG。');
      return blob;
    } finally {
      canvas.width = canvas.height = 0;
    }
  }

  function imageSummary(blob) {
    const unit = blob.size < 1048576 ? 'KiB' : 'MiB';
    const size = blob.size / (unit === 'KiB' ? 1024 : 1048576);
    return blob.type.slice(6).toUpperCase() + ' · ' + size.toFixed(1) + ' ' + unit;
  }

  function clipboardFormat(format) {
    if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') return null;
    return ClipboardItem.supports?.('image/' + format) ? format : 'png';
  }

  // Embed the export so copied HTML can carry the image outside this site.
  function previewSource(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  function selectPreviewImage(img) {
    img.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNode(img);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }

  // Use the manager's pinned resources in a short-lived worker. No card data
  // leaves the browser, and closing the worker releases its WASM heap.
  async function encodeInWorker(pixels, format) {
    if (typeof GM_getResourceText !== 'function') throw new Error('缺少编码资源，请更新油猴脚本。');
    const code = [
      GM_getResourceText(format + 'JS'), GM_getResourceText(format + 'Options'),
      `self.onmessage = async ({data: {data, width, height, wasm, quality}}) => {
        try {
          const encoder = await Module({wasmBinary: wasm, locateFile: () => ''});
          const bytes = encoder.encode(new Uint8Array(data.buffer), width, height,
            {...defaultOptions, quality});
          self.postMessage(bytes);
        } catch { self.postMessage(null); }
      };`
    ];
    const response = await fetch(GM_getResourceURL(format + 'Wasm'));
    if (!response.ok) throw new Error('无法读取编码资源');
    const wasm = await response.arrayBuffer();
    const url = URL.createObjectURL(new Blob([code.join('\n')], { type: 'text/javascript' }));
    let worker, timer;
    try {
      return await new Promise((resolve, reject) => {
        const fail = () => reject(new Error('编码失败，请换用其他格式。'));
        worker = new Worker(url, { type: 'module' });
        worker.onerror = fail;
        worker.onmessage = ({ data }) => {
          if (!data?.byteLength) return fail();
          resolve(new Blob([data], { type: 'image/' + format }));
        };
        timer = setTimeout(fail, 60000);
        const { data, width, height } = pixels;
        worker.postMessage({ data, width, height, wasm, quality: format === 'avif' ? 62 : 85 },
          [data.buffer, wasm]);
      });
    } finally {
      clearTimeout(timer);
      worker?.terminate();
      URL.revokeObjectURL(url);
    }
  }

  // ---------------------------------------------------------------------------
  // Studio Modal UI
  // ---------------------------------------------------------------------------
  function preferenceSwitch(key) {
    return `<span class="zsc-switch">
      <input type="checkbox" role="switch" data-pref="${key}">
      <span class="zsc-switch-track" aria-hidden="true"></span>
    </span>`;
  }

  function openShareStudio(data) {
    // Remove existing modal if any
    document.querySelector('.zsc-modal-backdrop')?.remove();

    const prefs = loadPrefs();
    let mode = data.excerpt ? 'excerpt' : 'full';
    let viewTab = 'live'; // live | image
    let currentCardEl = null;
    const exportsByFormat = new Map();
    let isBusy = false;

    const backdrop = document.createElement('div');
    backdrop.className = 'zsc-modal-backdrop';

    const shell = document.createElement('div');
    shell.className = 'zsc-modal-shell';
    shell.addEventListener('click', (e) => e.stopPropagation());

    const studioTitle = isXhs ? '小红书分享卡片' : '知乎分享卡片';
    const copyKey = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘C' : 'Ctrl+C';
    // Header
    const header = document.createElement('div');
    header.className = 'zsc-modal-header';
    header.innerHTML = `
      <div class="zsc-modal-title">
        <span>${studioTitle}</span>
      </div>
      <div class="zsc-view-tabs">
        <button type="button" class="zsc-view-tab active" data-tab="live">实时排版预览</button>
        <button type="button" class="zsc-view-tab" data-tab="image">图片预览</button>
      </div>
      <button type="button" class="zsc-close-btn" title="关闭 (ESC)">&times;</button>
    `;

    // Body
    const modalBody = document.createElement('div');
    modalBody.className = 'zsc-modal-body';

    const stage = document.createElement('div');
    stage.className = 'zsc-stage';

    const titleLabel = data.kind === '知乎回答' ? '问题' : '标题';
    const textFields = {
      title: titleLabel, body: '全文', authorName: '作者', authorBio: '作者简介',
      votes: isXhs ? '点赞数' : '赞同数', timeText: '时间', url: '原文链接',
    };
    if (isXhs) delete textFields.authorBio;
    if (!Array.isArray(prefs.textFields)) prefs.textFields = Object.keys(textFields);

    const sidebar = document.createElement('div');
    sidebar.className = 'zsc-sidebar';
    sidebar.innerHTML = `
      <div class="zsc-sidebar-scroll">
        <div>
          <div class="zsc-section-label">内容范围</div>
          <div class="zsc-seg-group">
            <button type="button" class="zsc-seg-btn" data-mode="full">完整内容</button>
            <button type="button" class="zsc-seg-btn" data-mode="excerpt" ${
              data.excerpt ? '' : 'disabled title="在正文划词选中后再点击即可启用"'
            }>选中金句</button>
          </div>
          <label class="zsc-toggle-row" style="margin-top:12px">
            <span>${isXhs ? '包含笔记配图（' + data.photos.length + '）' : '包含正文图片'}</span>
            ${preferenceSwitch('showBodyImages')}
          </label>
          ${data.photos?.length > 1 ? `
            <label class="zsc-toggle-row" style="margin-top:10px">
              <span>只用当前图（第 ${data.current + 1} 张）</span>
              ${preferenceSwitch('currentPhotoOnly')}
            </label>` : ''}
        </div>

        <div>
          <div class="zsc-section-label">卡片主题</div>
          <div class="zsc-seg-group zsc-themes">
            <button type="button" class="zsc-seg-btn" data-theme="system" title="跟随系统深浅色模式">
              <span class="zsc-swatch" style="background:linear-gradient(135deg, #ffffff 50%, #161b22 50%)"></span>系统
            </button>
            <button type="button" class="zsc-seg-btn" data-theme="light">
              <span class="zsc-swatch" style="background:#ffffff"></span>纸白
            </button>
            <button type="button" class="zsc-seg-btn" data-theme="warm">
              <span class="zsc-swatch" style="background:#fbf8f1"></span>暖纸
            </button>
            <button type="button" class="zsc-seg-btn" data-theme="dark">
              <span class="zsc-swatch" style="background:#161b22"></span>暗夜
            </button>
            <button type="button" class="zsc-seg-btn" data-theme="blue">
              <span class="zsc-swatch" style="background:#1772f6"></span>知乎蓝
            </button>
          </div>
        </div>

        <div class="zsc-seg-group zsc-sizing">
          <div>
            <div class="zsc-section-label">卡片宽度</div>
            <div class="zsc-seg-group cols-3">
              ${[480, 600, 720].map((width) => `<button type="button" class="zsc-seg-btn" data-width="${width}">${width}</button>`).join('')}
            </div>
          </div>
          <div>
            <div class="zsc-section-label">导出倍率</div>
            <div class="zsc-seg-group cols-3">
              ${[1, 1.5, 2].map((scale) => `<button type="button" class="zsc-seg-btn" data-scale="${scale}">${scale}×</button>`).join('')}
            </div>
          </div>
        </div>
        <div>
          <div class="zsc-section-label">显示开关</div>
          <div class="zsc-toggle-list">
            <label class="zsc-toggle-row">
              <span>${isXhs ? '显示笔记标题' : '显示问题/文章标题'}</span>
              ${preferenceSwitch('showTitle')}
            </label>
            <label class="zsc-toggle-row">
              <span>${isXhs ? '显示作者与头像' : '显示作者头像与简介'}</span>
              ${preferenceSwitch('showAuthor')}
            </label>
            <label class="zsc-toggle-row">
              <span>显示${textFields.votes}与时间</span>
              ${preferenceSwitch('showMeta')}
            </label>
            <label class="zsc-toggle-row">
              <span>显示底部原文二维码</span>
              ${preferenceSwitch('showQr')}
            </label>
            <label class="zsc-toggle-row">
              <span>保留外框渐变留白</span>
              ${preferenceSwitch('showFrame')}
            </label>
          </div>
        </div>
        <details class="zsc-text-options">
          <summary>自定义复制 · <span data-role="field-count"></span></summary>
          <div class="zsc-seg-group">
            <label class="zsc-toggle-row">
              全选<input type="checkbox" data-select-all>
            </label>
            ${Object.entries(textFields).map(([key, label]) => `
              <label class="zsc-toggle-row">
                ${label}<input type="checkbox" data-field="${key}">
              </label>`).join('')}
          </div>
        </details>
      </div>

      <div class="zsc-sidebar-footer">
        <div class="zsc-seg-group" role="group" aria-label="只复制文本">
          <button type="button" class="zsc-btn-secondary" data-text="body">复制${titleLabel} + 全文</button>
          <button type="button" class="zsc-btn-secondary" data-text="custom">按勾选复制</button>
        </div>
        <div class="zsc-image-actions" role="group" aria-label="导出图片">
          <select data-role="format" aria-label="图片格式" title="预览、下载与分享格式">
            ${Object.entries(FORMATS).map(([key, name]) => `<option value="${key}">${name}</option>`).join('')}
          </select>
          <button type="button" class="zsc-btn-secondary" data-action="download">下载</button>
          <button type="button" class="zsc-btn-primary" data-action="copy"></button>
        </div>
        <div class="zsc-status-text" data-role="status" role="status"></div>
      </div>
    `;

    modalBody.appendChild(stage);
    modalBody.appendChild(sidebar);
    shell.appendChild(header);
    shell.appendChild(modalBody);
    backdrop.appendChild(shell);
    document.body.appendChild(backdrop);
    shell.tabIndex = -1;
    shell.focus({ preventScroll: true });

    const statusEl = sidebar.querySelector('[data-role="status"]');
    const copyBtn = sidebar.querySelector('[data-action="copy"]');
    const downloadBtn = sidebar.querySelector('[data-action="download"]');

    const formatSelect = sidebar.querySelector('[data-role="format"]');
    formatSelect.value = prefs.format;
    formatSelect.addEventListener('change', () => {
      prefs.format = formatSelect.value;
      savePrefs(prefs);
      setStatus('');
      refreshView();
    });

    function setStatus(text, type = '') {
      statusEl.textContent = text;
      statusEl.className = `zsc-status-text ${type}`;
    }

    function syncControlsUI() {
      sidebar.querySelectorAll('[data-mode]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.mode === mode);
      });
      sidebar.querySelectorAll('[data-theme]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.theme === prefs.theme);
      });
      sidebar.querySelectorAll('[data-scale]').forEach((btn) => {
        btn.classList.toggle('active', Number(btn.dataset.scale) === prefs.scale);
      });
      const direct = clipboardFormat(prefs.format);
      copyBtn.textContent = direct ? '复制 ' + FORMATS[direct] : '手动复制';
      copyBtn.title = direct === prefs.format
        ? '复制当前格式的图片'
        : `实时排版时可按 ${copyKey} 复制 ${FORMATS[prefs.format]}`;
      downloadBtn.title = '下载 ' + FORMATS[prefs.format];
      sidebar.querySelectorAll('[data-width]').forEach((btn) => {
        btn.classList.toggle('active', Number(btn.dataset.width) === prefs.width);
      });
      sidebar.querySelectorAll('input[data-pref]').forEach((input) => {
        input.checked = Boolean(prefs[input.dataset.pref]);
        if (isXhs && ['showBodyImages', 'currentPhotoOnly'].includes(input.dataset.pref)) {
          input.disabled = mode === 'excerpt' || !data.photos.length ||
            (input.dataset.pref === 'currentPhotoOnly' && !prefs.showBodyImages);
        }
        if (input.dataset.pref === 'showQr') input.disabled = !data.url;
      });
      header.querySelectorAll('.zsc-view-tab').forEach((tab) => {
        tab.classList.toggle('active', tab.dataset.tab === viewTab);
      });
    }

    function showLiveCard() {
      const hint = document.createElement('div');
      hint.className = 'zsc-stage-hint';
      const shortcut = document.createElement('button');
      shortcut.type = 'button';
      shortcut.className = 'zsc-copy-shortcut';
      shortcut.textContent = `复制 ${FORMATS[prefs.format]}  ${copyKey}`;
      shortcut.addEventListener('click', () => copyCard(prefs.format));
      hint.append(shortcut, '· 图片预览可查看大小或拖出原图');
      stage.replaceChildren(hint, currentCardEl);
    }

    function renderLiveCard() {
      exportsByFormat.clear();
      currentCardEl = createCardElement(data, prefs, mode);
      showLiveCard();
      // Pre-inline images in background so clicking Copy is near-instant
      const card = currentCardEl;
      inlineAllImages(card).catch((err) => {
        if (isXhs && card === currentCardEl) setStatus(err.message, 'error');
      });
    }

    function getExport(format = prefs.format) {
      if (exportsByFormat.has(format)) return exportsByFormat.get(format);
      const card = currentCardEl;
      // Ensure card is mounted in DOM while capturing
      let tempWrap = null;
      if (!card.isConnected) {
        tempWrap = document.createElement('div');
        tempWrap.style.cssText =
          'position:fixed;left:-99999px;top:0;pointer-events:none;opacity:0;';
        tempWrap.appendChild(card);
        document.body.appendChild(tempWrap);
      }
      const task = renderElementToBlob(card, prefs.scale, format).catch((error) => {
        if (card === currentCardEl) exportsByFormat.delete(format);
        throw error;
      }).finally(() => tempWrap?.remove());
      exportsByFormat.set(format, task);
      return task;
    }

    async function showRenderedImageView() {
      const card = currentCardEl;
      // A shortcut may already be capturing the live card. Keep it mounted.
      const loading = document.createElement('div');
      loading.className = 'zsc-stage-hint';
      loading.textContent = '正在生成图片，请稍候…';
      if (stage.contains(card)) stage.firstElementChild.replaceWith(loading);
      else stage.replaceChildren(loading);
      try {
        const blob = await getExport();
        if (card !== currentCardEl || viewTab !== 'image' || !backdrop.isConnected) return;
        const wrap = document.createElement('div');
        wrap.className = 'zsc-rendered-img-wrap';

        const hint = document.createElement('div');
        hint.className = 'zsc-stage-hint';
        hint.textContent = `${imageSummary(blob)} · ${prefs.scale}× · 按 ${copyKey} 复制，点图片可重新选中。粘贴可能转码，保留原格式请下载。`;

        const img = document.createElement('img');
        img.className = 'zsc-rendered-img';
        img.alt = data.title || studioTitle;
        img.tabIndex = 0;
        img.draggable = true;
        img.addEventListener('click', () => selectPreviewImage(img));
        img.addEventListener('dragstart', (e) => {
          e.dataTransfer?.items?.add(new File([blob], fileName(blob), { type: blob.type }));
        });

        // Very tall PNGs can load and display even when decode() rejects.
        const src = await previewSource(blob);
        await new Promise((resolve, reject) => {
          img.onload = resolve;
          img.onerror = () => reject(new Error('浏览器无法预览这张图片，请尝试下载或降低倍率。'));
          img.src = src;
        });
        if (card !== currentCardEl || viewTab !== 'image' || !backdrop.isConnected) return;
        wrap.append(hint, img);
        stage.replaceChildren(wrap);
        selectPreviewImage(img);
      } catch (err) {
        if (card !== currentCardEl || viewTab !== 'image' || !backdrop.isConnected) return;
        setStatus(err.message || '渲染失败', 'error');
        viewTab = 'live';
        syncControlsUI();
        renderLiveCard();
      }
    }

    function refreshView() {
      syncControlsUI();
      if (viewTab === 'live') {
        renderLiveCard();
      } else {
        currentCardEl = createCardElement(data, prefs, mode);
        exportsByFormat.clear();
        showRenderedImageView();
      }
    }

    // Bind events
    header.querySelector('.zsc-close-btn').addEventListener('click', closeModal);
    backdrop.addEventListener('click', closeModal);

    function onKeyDown(e) {
      if (e.key === 'Escape') {
        if (isXhs) e.stopPropagation();
        closeModal();
        return;
      }
      if (viewTab !== 'live' || !backdrop.isConnected || e.defaultPrevented || e.isComposing ||
          !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'c') return;
      // Leave normal text copying and the native image-preview selection alone.
      if ((!shell.contains(e.target) && e.target !== document.body) || e.target.isContentEditable ||
          e.target.matches('textarea, input:not([type="checkbox"])') || !window.getSelection()?.isCollapsed) return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) copyCard(prefs.format);
    }
    window.addEventListener('keydown', onKeyDown, isXhs);

    function onSystemThemeChange() {
      if (prefs.theme === 'system') {
        refreshView();
      }
    }
    if (systemDarkMedia) {
      if (typeof systemDarkMedia.addEventListener === 'function') {
        systemDarkMedia.addEventListener('change', onSystemThemeChange);
      } else if (typeof systemDarkMedia.addListener === 'function') {
        systemDarkMedia.addListener(onSystemThemeChange);
      }
    }

    function closeModal() {
      if (isXhs) imageDataUrlCache.clear();
      window.removeEventListener('keydown', onKeyDown, isXhs);
      if (systemDarkMedia) {
        if (typeof systemDarkMedia.removeEventListener === 'function') {
          systemDarkMedia.removeEventListener('change', onSystemThemeChange);
        } else if (typeof systemDarkMedia.removeListener === 'function') {
          systemDarkMedia.removeListener(onSystemThemeChange);
        }
      }
      exportsByFormat.clear();
      backdrop.remove();
    }

    header.querySelectorAll('.zsc-view-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        const nextTab = tab.dataset.tab;
        if (nextTab === viewTab) return;
        setStatus('');
        viewTab = nextTab;
        syncControlsUI();
        if (viewTab === 'live') {
          showLiveCard();
        } else {
          showRenderedImageView();
        }
      });
    });

    sidebar.querySelectorAll('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        mode = btn.dataset.mode;
        setStatus('');
        refreshView();
      });
    });

    sidebar.querySelectorAll('[data-theme]').forEach((btn) => {
      btn.addEventListener('click', () => {
        prefs.theme = btn.dataset.theme;
        savePrefs(prefs);
        setStatus('');
        refreshView();
      });
    });

    sidebar.querySelectorAll('[data-width], [data-scale]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.width) prefs.width = Number(btn.dataset.width);
        else prefs.scale = Number(btn.dataset.scale);
        savePrefs(prefs);
        setStatus('');
        refreshView();
      });
    });

    sidebar.querySelectorAll('input[data-pref]').forEach((input) => {
      input.addEventListener('change', () => {
        prefs[input.dataset.pref] = input.checked;
        savePrefs(prefs);
        setStatus('');
        refreshView();
      });
    });

    const fields = Array.from(sidebar.querySelectorAll('[data-field]'));
    const selectAll = sidebar.querySelector('[data-select-all]');
    function syncTextSelection() {
      const count = fields.filter((field) => field.checked).length;
      sidebar.querySelector('[data-role="field-count"]').textContent = `已选 ${count} 项`;
      selectAll.checked = count === fields.length;
      selectAll.indeterminate = count > 0 && count < fields.length;
    }
    function saveTextSelection() {
      prefs.textFields = fields.filter((field) => field.checked).map((field) => field.dataset.field);
      syncTextSelection();
      savePrefs(prefs);
      setStatus('');
    }
    const textOptions = sidebar.querySelector('.zsc-text-options');
    textOptions.addEventListener('toggle', () => {
      if (textOptions.open) textOptions.scrollIntoView({ block: 'nearest' });
    });
    fields.forEach((field) => {
      field.checked = prefs.textFields.includes(field.dataset.field);
      field.addEventListener('change', saveTextSelection);
    });
    selectAll.addEventListener('change', () => {
      fields.forEach((field) => { field.checked = selectAll.checked; });
      saveTextSelection();
    });
    syncTextSelection();

    sidebar.querySelectorAll('[data-text]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (isBusy) return;
        isBusy = true;
        try {
          const keys = btn.dataset.text === 'body' ? ['title', 'body'] : prefs.textFields;
          if (!keys.length) {
            setStatus('请至少勾选一项。', 'error');
            return;
          }
          const text = buildPlainText(data, keys);
          if (!text) {
            setStatus('所选内容为空，请检查勾选项或展开全文。', 'error');
            return;
          }
          await copyPlainText(text);
          setStatus('已复制纯文本', 'success');
        } catch {
          setStatus('复制失败，请检查剪贴板权限。', 'error');
        } finally {
          isBusy = false;
        }
      });
    });

    // The sidebar offers a native bitmap even when the shortcut uses rich text.
    copyBtn.addEventListener('click', () => copyCard(clipboardFormat(prefs.format) || prefs.format));

    async function copyCard(format) {
      if (isBusy) return;
      const card = currentCardEl;
      const isCurrent = () => backdrop.isConnected && currentCardEl === card;
      isBusy = true;
      copyBtn.disabled = true;
      setStatus(`正在复制 ${FORMATS[format]}…`);

      try {
        const direct = clipboardFormat(format);
        if (!direct) {
          setStatus(`图片选中后请按 ${copyKey} 复制。`);
          viewTab = 'image';
          syncControlsUI();
          await showRenderedImageView();
          return;
        }
        // Submit the promise during the keypress, even when encoding takes seconds.
        // For unsupported MIME types carry the selected image inside HTML, just
        // like copying an embedded preview, without generating another PNG.
        const rich = direct !== format;
        const type = rich ? 'text/html' : 'image/' + format;
        const file = getExport(format);
        const payload = file.then(async (blob) => {
          const value = rich
            ? new Blob(['<img src="', await previewSource(blob), '">'], { type })
            : blob;
          if (!isCurrent()) throw new Error('卡片已更改');
          return value;
        });
        const item = new ClipboardItem({ [type]: payload });
        await Promise.all([payload, navigator.clipboard.write([item])]);
        if (isCurrent()) {
          setStatus(`已复制${rich ? '富文本图片' : ''} ${imageSummary(await file)}`, 'success');
        }
      } catch {
        if (!isCurrent()) return;
        setStatus(`直接复制受限，请在图片预览按 ${copyKey} 或右键复制。`, 'error');
        viewTab = 'image';
        syncControlsUI();
        await showRenderedImageView();
      } finally {
        isBusy = false;
        copyBtn.disabled = false;
      }
    }

    const baseName = [data.title || data.kind, data.authorName]
      .filter(Boolean).map((part) => part.replace(/[\\/:*?"<>|]/g, '').slice(0, 32)).join('-');
    const fileName = (blob) => baseName + '.' + (blob.type === 'image/jpeg' ? 'jpg' : blob.type.slice(6));

    // Only offer the system share sheet when the browser can share image files.
    if (isXhs && navigator.share && navigator.canShare?.({
      files: [new File([''], baseName + '.png', { type: 'image/png' })],
    })) {
      const shareBtn = document.createElement('button');
      shareBtn.type = 'button';
      shareBtn.className = 'zsc-btn-secondary';
      shareBtn.dataset.action = 'share';
      shareBtn.textContent = '分享';
      downloadBtn.parentElement.classList.add('with-share');
      downloadBtn.after(shareBtn);
      shareBtn.addEventListener('click', async () => {
        if (isBusy) return;
        isBusy = true;
        shareBtn.disabled = true;
        setStatus('正在准备分享图片…');
        try {
          const card = currentCardEl;
          const blob = await getExport();
          if (!backdrop.isConnected || card !== currentCardEl) return;
          if (navigator.userActivation && !navigator.userActivation.isActive) {
            setStatus('图片已生成，请再点一次「分享」。');
            return;
          }
          const files = [new File([blob], fileName(blob), { type: blob.type })];
          if (!navigator.canShare({ files })) {
            setStatus('系统不支持分享此格式，请下载后发送。', 'error');
            return;
          }
          await navigator.share({ files });
          setStatus('');
        } catch (err) {
          if (err.name === 'AbortError') setStatus('');
          else setStatus(err.message || '无法分享，请复制图片或下载 PNG。', 'error');
        } finally {
          shareBtn.disabled = false;
          isBusy = false;
        }
      });
    }

    // Download the exact file shown in the rendered preview.
    downloadBtn.addEventListener('click', async () => {
      if (isBusy) return;
      isBusy = true;
      downloadBtn.disabled = true;
      setStatus('正在导出图片…');

      try {
        const card = currentCardEl;
        const blob = await getExport();
        if (card !== currentCardEl || !backdrop.isConnected) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName(blob);
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        setStatus('已开始下载 ' + imageSummary(blob), 'success');
      } catch (err) {
        setStatus(err?.message || '导出失败', 'error');
      } finally {
        isBusy = false;
        downloadBtn.disabled = false;
      }
    });

    // Initial render
    syncControlsUI();
    renderLiveCard();
  }

  // ---------------------------------------------------------------------------
  // Share entry points
  // ---------------------------------------------------------------------------
  const CARD_ICON_SVG = `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <rect x="3" y="3" width="18" height="18" rx="3"></rect>
      <circle cx="8.5" cy="8.5" r="1.5"></circle>
      <path d="M21 15l-5-5L5 21"></path>
    </svg>
  `;

  function xhsNoteRoot() {
    // Re-resolve on click: the site reuses the share popup across notes.
    return Array.from(document.querySelectorAll('#noteContainer, .note-container, .note-detail-mask'))
      .reverse().find((root) => root.getClientRects().length &&
        root.querySelector('#detail-desc, #detail-title, .note-content, .media-container'));
  }

  function xhsButton(inMenu, showLabel) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'zsc-action-btn ' + (inMenu ? 'zsc-xhs-menu' : 'zsc-xhs-action');
    button.title = '生成分享图 / 复制文本';
    button.setAttribute('aria-label', button.title);
    button.innerHTML = CARD_ICON_SVG + (showLabel ? '<span>生成分享图</span>' : '');
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const root = xhsNoteRoot();
      if (root) openShareStudio(extractXhsData(root));
    });
    return button;
  }

  function injectXhsButtons() {
    const root = xhsNoteRoot();
    // The share sheet can be mounted in a portal outside the note itself.
    document.querySelectorAll('.share-popup-container .share-tools, .share-wrapper .share-tools')
      .forEach((tools) => {
        const entry = tools.parentElement.querySelector('.zsc-xhs-menu');
        if (!root) entry?.remove();
        else if (!entry) tools.before(xhsButton(true, true));
      });
    if (!root) return;
    const bar = root.querySelector('.interactions .buttons, .interact-container .buttons, .buttons.engage-bar-style') ||
      root.querySelector('.interact-container, .interactions');
    const host = bar || root.querySelector('.note-content .bottom-container, .note-content') || root;
    const existing = root.querySelector('.zsc-xhs-action');
    if (existing?.parentElement === host) return;
    existing?.remove();
    const share = host.querySelector(':scope > .share-wrapper, :scope > .share-icon-container');
    host.insertBefore(xhsButton(false, !bar), share);
  }

  if (isXhs) {
    injectXhsButtons();
    let scheduled = false;
    new MutationObserver(() => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        injectXhsButtons();
      });
    }).observe(document.body, { childList: true, subtree: true });
    return;
  }

  function findContentRoot(fromEl) {
    return (
      fromEl.closest('.ContentItem') ||
      fromEl.closest('.AnswerItem') ||
      fromEl.closest('.ArticleItem') ||
      fromEl.closest('.Post-Main') ||
      document.body
    );
  }

  function findRightAnchor(bar) {
    let el =
      bar.querySelector('.ContentItem-rightButton') ||
      Array.from(bar.children).find((child) => {
        if (child.classList?.contains('zsc-action-btn')) return false;
        const text = cleanText(child);
        return text === '收起' || text.startsWith('收起');
      });
    while (el && el.parentElement !== bar) {
      el = el.parentElement;
    }
    return el || null;
  }

  const placementKey = 'zsc_native_share';
  let useShareMenu = typeof GM_getValue === 'function' && GM_getValue(placementKey, false);
  let activeShare = null;
  const fallbackBars = new WeakSet();

  function findShareButton(bar) {
    return Array.from(bar.querySelectorAll('button, [role="button"]')).find((btn) =>
      cleanText(btn) === '分享' || btn.getAttribute('aria-label') === '分享' || btn.title === '分享'
    );
  }

  function attachShareEntry() {
    if (!activeShare || !activeShare.trigger.isConnected) return;
    const { trigger, bar, data } = activeShare;
    const id = trigger.getAttribute('aria-controls') || trigger.getAttribute('aria-owns');
    const panel = (id && document.getElementById(id)) ||
      trigger.closest('.Popover')?.querySelector('.Popover-content') ||
      Array.from(document.querySelectorAll('.ShareMenu, .Popover-content, [role="menu"]'))
        .find((el) => el.getClientRects().length && /复制链接|微信好友|分享到微信|新浪微博/.test(cleanText(el)));
    if (!panel || !panel.getClientRects().length) return;
    const menu = panel.querySelector('.ShareMenu, .Menu, [role="menu"]') || panel;
    if (menu.querySelector('.zsc-share-entry')) return;
    const entry = document.createElement('button');
    entry.type = 'button';
    entry.className = 'Button Menu-item zsc-share-entry';
    entry.textContent = '生成分享图 / 复制文本';
    entry.style.cssText = 'display:block;width:100%;padding:10px 14px;white-space:nowrap;color:#1772f6;cursor:pointer';
    entry.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      trigger.click();
      openShareStudio(data);
    });
    activeShare = null;
    menu.appendChild(entry);
    fallbackBars.delete(bar);
    bar.querySelector('.zsc-action-btn')?.remove();
  }

  // Zhihu may mount the popover outside the answer. Remember the originating
  // answer and selection before the native button moves focus.
  function trackShare(event) {
    if (!useShareMenu || event.target.closest('.zsc-share-entry')) return;
    activeShare = null;
    const bar = event.target.closest('.ContentItem-actions');
    const trigger = bar && findShareButton(bar);
    if (!trigger?.contains(event.target)) return;
    document.querySelectorAll('.zsc-share-entry').forEach((el) => el.remove());
    const current = { trigger, bar, data: extractZhihuData(findContentRoot(bar)) };
    activeShare = current;
    requestAnimationFrame(attachShareEntry);
    setTimeout(() => {
      if (activeShare !== current) return;
      activeShare = null;
      if (!bar.isConnected) return;
      fallbackBars.add(bar);
      injectButtons([bar]);
    }, 1000);
  }

  document.addEventListener('pointerdown', trackShare, true);
  document.addEventListener('click', (event) => {
    // Keyboard activation has no preceding pointerdown.
    if (event.isTrusted && event.detail === 0) trackShare(event);
  }, true);

  if (typeof GM_registerMenuCommand === 'function') {
    GM_registerMenuCommand('切换入口位置（知乎分享菜单 / 独立按钮）', () => {
      useShareMenu = !useShareMenu;
      GM_setValue(placementKey, useShareMenu);
      activeShare = null;
      document.querySelectorAll('.zsc-share-entry').forEach((el) => el.remove());
      injectButtons();
    });
  }

  const barSelector = '.ContentItem-actions';
  const bodySelector = '.RichContent-inner, .Post-RichTextContainer, .RichText';

  function injectButtons(actionBars = document.querySelectorAll(barSelector)) {
    actionBars.forEach((bar) => {
      if (!bar.isConnected) return;
      const existingBtn = bar.querySelector('.zsc-action-btn');
      if (useShareMenu && !fallbackBars.has(bar) && findShareButton(bar)) {
        existingBtn?.remove();
        return;
      }
      const rightAnchor = findRightAnchor(bar);
      if (existingBtn) {
        // Keep the collapse ("收起") button at its default bottom-right position
        if (
          rightAnchor &&
          existingBtn.compareDocumentPosition(rightAnchor) & Node.DOCUMENT_POSITION_PRECEDING
        ) {
          bar.insertBefore(existingBtn, rightAnchor);
        }
        return;
      }

      const root = findContentRoot(bar);
      // Only attach to answers or articles that actually contain rich content
      if (!root.querySelector(bodySelector)) return;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'zsc-action-btn';
      btn.title = '复制纯文本或生成分享图片（划词选中文字后点击可生成金句）';
      btn.innerHTML = `${CARD_ICON_SVG}<span>生成分享图</span>`;

      btn.addEventListener('mousedown', (e) => {
        // Preserve any active text selection inside the answer until click runs
        e.preventDefault();
      });

      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();

        const data = extractZhihuData(root);
        openShareStudio(data);
      });

      if (rightAnchor) {
        bar.insertBefore(btn, rightAnchor);
      } else {
        bar.appendChild(btn);
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Bootstrap & MutationObserver
  // ---------------------------------------------------------------------------
  injectButtons();

  // Only startup and explicit placement changes need a page-wide scan.
  const pendingBars = new Set();
  const relevantSelector = `${barSelector}, ${bodySelector}`;
  let observerTimer = null;

  function collectBars(el) {
    if (el.matches(barSelector)) {
      pendingBars.add(el);
      return;
    }
    // The answer body can arrive after its action bar when expanding a card.
    const root = findContentRoot(el);
    if (root !== document.body) {
      root.querySelectorAll(barSelector).forEach((bar) => pendingBars.add(bar));
    }
  }

  const observer = new MutationObserver((records) => {
    if (activeShare) attachShareEntry();
    for (const { target, addedNodes } of records) {
      if (!target.isConnected) continue;
      const bar = target.closest(barSelector);
      if (bar) {
        // Ignore our own insertion, but restore buttons removed by a re-render.
        if (addedNodes.length !== 1 || !addedNodes[0].classList?.contains('zsc-action-btn')) {
          pendingBars.add(bar);
        }
        continue;
      }
      for (const node of addedNodes) {
        if (node.nodeType !== Node.ELEMENT_NODE || !node.isConnected) continue;
        if (node.matches(relevantSelector)) collectBars(node);
        node.querySelectorAll(relevantSelector).forEach(collectBars);
      }
    }
    if (!pendingBars.size || observerTimer !== null) return;
    observerTimer = setTimeout(() => {
      observerTimer = null;
      injectButtons(pendingBars);
      pendingBars.clear();
    }, 350);
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true,
  });
})();

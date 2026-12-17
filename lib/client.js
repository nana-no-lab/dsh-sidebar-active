/**
 * dsh-sidebar-active — Client half.
 *
 * Adds a small collapsible "进行中" group inside the sidebar, visually after the
 * host's pinned-session block and before the ordinary conversation area. It
 * lists sessions that are running, waiting for the user, or completed
 * but still unread. The rows are derived live from DSH's public uiWorkspace
 * snapshots and uiSession.sessionStatus; opening a row delegates to
 * uiWorkspace.openSession.
 *
 * Approval rows also offer inline Allow / Reject buttons, backed by the
 * pending approval's own answer() channel. Alt+J / Alt+K cycle through the
 * rows. The host's [data-runtime-pinned-host] can relocate during pin updates,
 * so the group keeps its sibling order in a MutationObserver and a flex order.
 * Other plugins may contribute a fallback anchor through
 * window.__dshSidebarActiveAnchorProviders; otherwise the shipped
 * sidebar.workspaces slot is used.
 */
window.__ModuleLoader__.load({
  id: 'dsh-sidebar-active',
  factory() {
    const NS = 'dsh-sidebar-active'
    const STORAGE_KEY = 'dsh-sidebar-active:collapsed.v1'
    const INSTANCE_KEY = '__dshSidebarActiveInstance__'
    const SUBAGENT_MODE_KEY = 'dsh-sidebar-active:subagent-mode.v1'
    const EXPANDED_KEY = 'dsh-sidebar-active:expanded.v1'
    const RETAINED_KEY = 'dsh-sidebar-active:retained.v1'
    const LEGACY_PINNED_KEY = 'dsh-sidebar-active:pinned.v1'
    const PINNED_HOST_SELECTOR = '[data-runtime-pinned-host]'
    const REFRESH_MS = 1000

    const CSS = `
/* Visual order is fixed even if the host relocates its pinned block in the DOM: pinned → Active → everything else. */
:has(> [data-dsa-group]) > [data-runtime-pinned-host]{order:-20!important}
:has(> [data-dsa-group]) > [data-dsa-group]{order:-10!important}
[data-dsa-group]{--dsa-accent:var(--dsw-alias-brand-primary-new-colorprimary-new-color,var(--dsw-alias-state-business-primary,#5686fe));--dsa-attention:var(--dsw-alias-state-warn-primary,#e8b931);--dsa-error:var(--dsw-alias-state-error-primary,#d33);--dsa-done:var(--dsw-alias-state-success-primary,#22a06b);display:flex;flex-direction:column;gap:1px;margin:0 calc(var(--dsh-sidebar-paint-inset,3px) + 1px) 2px;flex:none;min-width:0}
[data-dsa-group][hidden]{display:none!important}
[data-dsa-group][data-dsa-stale],[data-dsa-menu][data-dsa-stale],[data-dsa-archive-popover][data-dsa-stale],[data-dsa-row-menu][data-dsa-stale],[data-dsa-toast][data-dsa-stale]{display:none!important}
[data-dsa-head]{display:flex;align-items:center;gap:6px;width:100%;min-height:32px;box-sizing:border-box;padding:0 8px;border:0;background:transparent;color:var(--dsw-alias-label-secondary,inherit);font:inherit;font-size:14px;line-height:20px;border-radius:var(--dsw-radius-md,8px);cursor:pointer;text-align:left}
[data-dsa-head]:hover{background:var(--dsw-alias-interactive-hover,rgba(127,127,127,.12));color:var(--dsw-alias-label-primary,inherit)}
[data-dsa-head]:focus-visible{outline:2px solid var(--dsw-alias-label-primary,currentColor);outline-offset:1px}
[data-dsa-mark]{order:1;position:relative;display:inline-flex;align-items:center;justify-content:center;flex:none;width:18px;height:20px;color:var(--dsa-accent)}
[data-dsa-mark]::before{content:"";position:relative;z-index:1;display:block;width:7px;height:7px;border-radius:50%;background:currentColor}
[data-dsa-mark]::after{content:"";position:absolute;left:50%;top:50%;width:14px;height:14px;margin:-7px 0 0 -7px;box-sizing:border-box;border-radius:50%;border:1.5px solid currentColor;opacity:.42}
[data-dsa-group][data-dsa-kind="attention"] [data-dsa-mark]{color:var(--dsa-attention)}
[data-dsa-group][data-dsa-kind="error"] [data-dsa-mark]{color:var(--dsa-error)}
[data-dsa-group][data-dsa-kind="done"] [data-dsa-mark]{color:var(--dsa-done)}
[data-dsa-group][data-dsa-running="true"] [data-dsa-mark]::before{animation:dsa-breathe 1.4s ease-in-out infinite}
[data-dsa-group][data-dsa-running="true"] [data-dsa-mark]::after{animation:dsa-halo 1.4s ease-in-out infinite}
[data-dsa-label]{order:2;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-dsa-count]{order:3;margin-left:auto;flex:none;min-width:14px;padding:0 4px;border-radius:7px;background:color-mix(in srgb,currentColor 12%,transparent);font-size:10px;line-height:16px;text-align:center;font-variant-numeric:tabular-nums}
[data-dsa-chevron]{order:4;display:inline-flex;align-items:center;justify-content:center;flex:none;width:16px;height:20px;box-sizing:border-box;padding:0 3px;color:var(--dsw-alias-label-tertiary,inherit)}
[data-dsa-chevron]::before{content:"";display:block;width:8px;height:8px;border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;transform:rotate(45deg) translate(-1px,-1px);transition:transform .12s ease}
[data-dsa-chevron][data-dsa-chevron-collapsed="true"]::before{transform:rotate(-45deg) translate(0,0)}
[data-dsa-list]{display:flex;flex-direction:column;gap:1px;padding:0 0 1px}
[data-dsa-list][hidden]{display:none!important}
[data-dsa-row]{display:flex;align-items:center;gap:6px;min-width:0;min-height:32px;box-sizing:border-box;padding:0 8px;border-radius:var(--dsw-radius-md,8px);cursor:pointer;font-size:14px;line-height:20px;color:var(--dsw-alias-label-primary,inherit)}
[data-dsa-row]:hover{background:var(--dsw-alias-interactive-hover,rgba(127,127,127,.12))}
[data-dsa-row][aria-selected="true"]{background:var(--dsw-alias-interactive-selected,rgba(127,127,127,.2))}
[data-dsa-row]:focus-visible{outline:2px solid var(--dsw-alias-label-primary,currentColor);outline-offset:-1px}
[data-dsa-dot]{flex:none;width:8px;height:8px;border-radius:50%;background:var(--dsa-done)}
[data-dsa-dot="running"]{background:var(--dsa-accent);animation:dsa-pulse 1.4s ease-in-out infinite}
[data-dsa-dot="attention"]{background:var(--dsa-attention)}
[data-dsa-dot="error"]{background:var(--dsa-error)}
[data-dsa-dot="idle"]{background:var(--dsw-alias-label-tertiary,currentColor);opacity:.6}
[data-dsa-title]{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-dsa-state]{flex:none;color:var(--dsw-alias-label-tertiary,inherit);font-size:10px;line-height:16px;white-space:nowrap}
[data-dsa-state]:empty{display:none}
[data-dsa-state="running"]{color:var(--dsa-accent)}
[data-dsa-state="attention"]{color:var(--dsw-alias-state-warn-label,var(--dsa-attention))}
[data-dsa-state="error"]{color:var(--dsa-error)}
[data-dsa-row][data-dsa-pinned-idle="true"] [data-dsa-state]{display:inline-flex;color:var(--dsw-alias-label-tertiary,inherit)}
[data-dsa-row][data-dsa-pinned-idle="true"] [data-dsa-state]::before{content:"已暂留"}
[data-dsa-row][data-dsa-seen="true"] [data-dsa-dot]{background:var(--dsw-alias-label-tertiary,currentColor);opacity:.6}
[data-dsa-row][data-dsa-seen="true"] [data-dsa-state]{color:var(--dsw-alias-label-tertiary,inherit)}
[data-dsa-group][data-dsa-kind="idle"] [data-dsa-mark]{color:var(--dsw-alias-label-tertiary,currentColor)}
[data-dsa-actions]{display:none;flex:none;align-items:center;gap:4px}
[data-dsa-row][data-dsa-approval] [data-dsa-act]{appearance:none;-webkit-appearance:none;box-sizing:border-box;flex:none;min-height:22px;padding:1px 7px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.4));border-radius:6px;background:transparent;color:var(--dsw-alias-label-primary,inherit);font:inherit;font-size:11px;line-height:16px;white-space:nowrap;cursor:pointer}
[data-dsa-row][data-dsa-approval] [data-dsa-act="allow"]{border-color:color-mix(in srgb,var(--dsa-accent) 55%,transparent);color:var(--dsa-accent)}
[data-dsa-row][data-dsa-approval] [data-dsa-act]:hover:not(:disabled){background:var(--dsw-alias-interactive-hover,rgba(127,127,127,.12))}
[data-dsa-row][data-dsa-approval] [data-dsa-act]:focus-visible{outline:2px solid var(--dsw-alias-label-primary,currentColor);outline-offset:1px}
[data-dsa-row][data-dsa-approval] [data-dsa-act]:disabled{opacity:.55;cursor:default}
[data-dsa-row][data-dsa-indent]{padding-left:20px}
[data-dsa-subs]{appearance:none;-webkit-appearance:none;box-sizing:border-box;flex:none;min-width:20px;min-height:18px;padding:0 5px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.35));border-radius:9px;background:transparent;color:var(--dsw-alias-label-tertiary,inherit);font:inherit;font-size:10px;line-height:16px;text-align:center;white-space:nowrap;cursor:pointer}
[data-dsa-subs]:hover{background:var(--dsw-alias-interactive-hover,rgba(127,127,127,.12));color:var(--dsw-alias-label-primary,inherit)}
[data-dsa-subs]:focus-visible{outline:2px solid var(--dsw-alias-label-primary,currentColor);outline-offset:1px}
[data-dsa-subs][hidden]{display:none!important}
[data-dsa-pin]{appearance:none;-webkit-appearance:none;display:none;align-items:center;justify-content:center;flex:none;width:22px;height:22px;padding:0;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-tertiary,inherit);cursor:pointer}
[data-dsa-pin] svg{display:block;width:14px;height:14px}
[data-dsa-pin]:hover{background:var(--dsw-alias-interactive-hover,rgba(127,127,127,.12));color:var(--dsw-alias-label-primary,inherit)}
[data-dsa-pin]:focus-visible{outline:2px solid var(--dsw-alias-label-primary,currentColor);outline-offset:1px}
[data-dsa-row][data-dsa-pinned="true"] [data-dsa-pin]{display:inline-flex;color:var(--dsa-accent)}
[data-dsa-row][data-dsa-pinned="true"] [data-dsa-pin]:hover{color:var(--dsa-accent)}
[data-dsa-archive]{appearance:none;-webkit-appearance:none;display:none;flex:none;align-items:center;justify-content:center;width:22px;height:22px;padding:0;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-tertiary,inherit);cursor:pointer}
[data-dsa-archive] svg{display:block;width:14px;height:14px}
[data-dsa-archive]:hover:not(:disabled){background:var(--dsw-alias-interactive-hover,rgba(127,127,127,.12));color:var(--dsw-alias-label-primary,inherit)}
[data-dsa-archive]:focus-visible{outline:2px solid var(--dsw-alias-label-primary,currentColor);outline-offset:1px}
[data-dsa-archive]:disabled{opacity:.55;cursor:default}
[data-dsa-row][data-dsa-archiving="true"] [data-dsa-state]{color:var(--dsw-alias-label-tertiary,inherit)}
[data-dsa-row][data-dsa-archive-failed="true"] [data-dsa-state]{color:var(--dsa-error)}
[data-dsa-more]{appearance:none;-webkit-appearance:none;display:none;flex:none;align-items:center;justify-content:center;width:22px;height:22px;padding:0;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-tertiary,inherit);cursor:pointer}
[data-dsa-more] svg{display:block;width:14px;height:14px}
[data-dsa-more]:hover:not(:disabled){background:var(--dsw-alias-interactive-hover,rgba(127,127,127,.12));color:var(--dsw-alias-label-primary,inherit)}
[data-dsa-more]:focus-visible{outline:2px solid var(--dsw-alias-label-primary,currentColor);outline-offset:1px}
[data-dsa-more]:disabled{opacity:.55;cursor:default}
[data-dsa-archive-popover]{position:fixed;z-index:1200;box-sizing:border-box;width:min(300px,calc(100vw - 16px));padding:12px;display:flex;flex-direction:column;gap:8px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.35));border-radius:var(--dsw-radius-lg,14px);background:var(--dsw-menu-surface-fill,var(--dsw-alias-bg-l1,#fcfdfe));color:var(--dsw-alias-label-primary,inherit);font:inherit;font-size:13px;line-height:19px;box-shadow:var(--dsw-elevation-prominent,0 3px 8px rgba(0,0,0,.04),0 0 20px rgba(0,0,0,.05))}
[data-dsa-archive-popover][hidden]{display:none!important}
[data-dsa-pop-title]{font-weight:600}
[data-dsa-pop-desc]{color:var(--dsw-alias-label-secondary,inherit);font-size:12px}
[data-dsa-pop-activity]{margin:0;padding:0 0 0 18px;display:flex;flex-direction:column;gap:3px;max-height:140px;overflow:auto;font-size:12px;line-height:18px;color:var(--dsw-alias-label-primary,inherit)}
[data-dsa-pop-activity][hidden]{display:none!important}
[data-dsa-pop-error]{color:var(--dsa-error);font-size:12px;line-height:18px}
[data-dsa-pop-error][hidden]{display:none!important}
[data-dsa-pop-actions]{display:flex;justify-content:flex-end;gap:6px}
[data-dsa-archive-popover] button{appearance:none;-webkit-appearance:none;box-sizing:border-box;min-height:28px;padding:3px 10px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.4));border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary,inherit);font:inherit;font-size:12px;line-height:18px;white-space:nowrap;cursor:pointer}
[data-dsa-archive-popover] button[data-dsa-archive-confirm]{border-color:color-mix(in srgb,var(--dsa-error) 55%,transparent);color:var(--dsa-error)}
[data-dsa-archive-popover] button:hover:not(:disabled){background:var(--dsw-alias-interactive-hover,rgba(127,127,127,.12))}
[data-dsa-archive-popover] button:focus-visible{outline:2px solid var(--dsw-alias-label-primary,currentColor);outline-offset:1px}
[data-dsa-archive-popover] button:disabled{opacity:.55;cursor:default}
[data-dsa-row-menu]{position:fixed;z-index:1150;box-sizing:border-box;min-width:140px;max-width:calc(100vw - 16px);padding:4px;display:flex;flex-direction:column;gap:0;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.3));border-radius:var(--dsw-radius-md,12px);background:var(--dsw-menu-surface-fill,var(--dsw-alias-bg-l1,#fcfdfe));color:var(--dsw-alias-label-primary,inherit);font:inherit;box-shadow:var(--dsw-elevation-prominent,0 3px 8px rgba(0,0,0,.04),0 0 20px rgba(0,0,0,.05))}
[data-dsa-row-menu][hidden]{display:none!important}
[data-dsa-row-menu-item]{appearance:none;-webkit-appearance:none;display:flex;align-items:center;width:100%;box-sizing:border-box;min-height:34px;padding:6px 10px;border:0;border-radius:var(--dsw-radius-md,8px);background:transparent;color:inherit;font:inherit;font-size:13px;line-height:20px;text-align:left;white-space:nowrap;cursor:pointer}
[data-dsa-row-menu-item]:hover,[data-dsa-row-menu-item]:focus-visible{background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-interactive-hover,rgba(127,127,127,.12)));outline:none}
[data-dsa-row-menu-item]:disabled{opacity:.55;cursor:default}
[data-dsa-toast]{position:fixed;z-index:1300;left:50%;bottom:20px;transform:translateX(-50%);display:flex;align-items:center;gap:10px;box-sizing:border-box;max-width:calc(100vw - 24px);padding:8px 10px 8px 12px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.35));border-radius:12px;background:var(--dsw-menu-surface-fill,var(--dsw-alias-bg-l1,#fcfdfe));color:var(--dsw-alias-label-primary,inherit);font:inherit;font-size:13px;line-height:18px;box-shadow:var(--dsw-elevation-prominent,0 3px 8px rgba(0,0,0,.04),0 0 20px rgba(0,0,0,.05))}
[data-dsa-toast][hidden]{display:none!important}
[data-dsa-toast-text]{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-dsa-toast] button{appearance:none;-webkit-appearance:none;flex:none;min-height:26px;padding:2px 8px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.35));border-radius:8px;background:transparent;color:inherit;font:inherit;font-size:12px;line-height:18px;cursor:pointer}
[data-dsa-toast] [data-dsa-undo]{border-color:color-mix(in srgb,var(--dsa-accent) 45%,transparent);color:var(--dsa-accent);font-weight:600}
[data-dsa-toast] button:hover:not(:disabled){background:var(--dsw-alias-interactive-hover,rgba(127,127,127,.12))}
[data-dsa-toast] button:focus-visible{outline:2px solid var(--dsw-alias-label-primary,currentColor);outline-offset:1px}
[data-dsa-toast] button:disabled{opacity:.55;cursor:default}
[data-dsa-toast] [data-dsa-toast-close]{padding:2px 6px;font-size:14px}
[data-dsa-live]{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
[data-dsa-menu]{position:fixed;z-index:1100;isolation:isolate;box-sizing:border-box;min-width:min(144px,calc(100vw - 24px));max-width:min(360px,calc(100vw - 24px));padding:4px;display:flex;flex-direction:column;gap:0;border:0;border-radius:var(--dsw-radius-lg,16px);box-shadow:var(--dsw-elevation-prominent,0 3px 8px rgba(0,0,0,.04),0 0 20px rgba(0,0,0,.05));color:var(--dsw-alias-label-primary,inherit);font:inherit}
[data-dsa-menu][hidden]{display:none!important}
[data-dsa-menu-material]{position:absolute;inset:0;z-index:-1;border-radius:inherit;background:var(--dsw-menu-surface-fill,var(--dsw-alias-bg-l1,#fcfdfe));-webkit-backdrop-filter:var(--dsw-menu-backdrop-filter,blur(40px) saturate(150%));backdrop-filter:var(--dsw-menu-backdrop-filter,blur(40px) saturate(150%));pointer-events:none}
[data-dsa-menu-item]{appearance:none;-webkit-appearance:none;display:flex;align-items:center;gap:6px;width:100%;box-sizing:border-box;min-height:34px;padding:6px 8px;border:0;border-radius:var(--dsw-radius-md,12px);background:transparent;color:var(--dsw-alias-label-primary,inherit);font:inherit;font-size:13px;line-height:20px;text-align:left;white-space:nowrap;cursor:pointer}
[data-dsa-menu-item]:hover,[data-dsa-menu-item]:focus-visible{background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-interactive-hover,rgba(127,127,127,.12)));outline:none}
[data-dsa-menu-label]{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis}
[data-dsa-check]{display:inline-flex;align-items:center;justify-content:center;flex:none;width:14px;height:14px;color:var(--dsw-alias-label-primary,inherit)}
[data-dsa-check][hidden]{display:none!important}
[data-dsa-check] svg{display:block;width:14px;height:14px}
@media (hover:hover) and (pointer:fine){
  [data-dsa-row]:hover [data-dsa-pin],
  [data-dsa-row]:focus-within [data-dsa-pin]{display:inline-flex}
  [data-dsa-row]:hover [data-dsa-archive],
  [data-dsa-row]:focus-within [data-dsa-archive]{display:inline-flex}
  [data-dsa-row][data-dsa-approval]:hover [data-dsa-actions],
  [data-dsa-row][data-dsa-approval]:focus-within [data-dsa-actions]{display:inline-flex}
  [data-dsa-row][data-dsa-approval]:not([data-dsa-failed="true"]):hover [data-dsa-state],
  [data-dsa-row][data-dsa-approval]:not([data-dsa-failed="true"]):focus-within [data-dsa-state]{display:none}
}
@media (hover:none){
  [data-dsa-pin]{display:inline-flex}
  [data-dsa-archive]{display:inline-flex}
  [data-dsa-row][data-dsa-approval] [data-dsa-actions]{display:inline-flex}
  [data-dsa-row][data-dsa-approval]:not([data-dsa-failed="true"]) [data-dsa-state]{display:none}
}
[data-dsa-row][data-dsa-archive-confirm="true"] [data-dsa-more]{display:none}
@media (hover:none),(max-width:700px){
  [data-dsa-row] [data-dsa-pin],[data-dsa-row] [data-dsa-archive]{display:none!important}
  [data-dsa-row][data-dsa-pinned="true"] [data-dsa-pin]{display:inline-flex!important}
  [data-dsa-more]{display:inline-flex}
}
@keyframes dsa-pulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.45;transform:scale(.8)}}
@keyframes dsa-breathe{0%,100%{transform:scale(1)}50%{transform:scale(.72)}}
@keyframes dsa-halo{0%,100%{transform:scale(.72);opacity:.62}50%{transform:scale(1.08);opacity:.18}}
@media (prefers-reduced-motion: reduce){[data-dsa-dot="running"]{animation:none}[data-dsa-group][data-dsa-running="true"] [data-dsa-mark]::before,[data-dsa-group][data-dsa-running="true"] [data-dsa-mark]::after{animation:none}}
`

    function getService(ctx, key) {
      try {
        if (ctx && typeof ctx.get === 'function') {
          const value = ctx.get(key)
          if (value !== undefined && value !== null) return value
        }
      } catch {
        /* service is not ready; fall back to property lookup */
      }
      let value = ctx
      const parts = String(key).split('.')
      for (const part of parts) {
        if (value === undefined || value === null) return undefined
        value = value[part]
      }
      return value
    }

    function snapshotOf(store) {
      try {
        if (store && typeof store.getSnapshot === 'function') return store.getSnapshot()
      } catch {
        /* a store that is not ready publishes nothing */
      }
      return undefined
    }

    function readCollapsed() {
      try {
        return window.localStorage.getItem(STORAGE_KEY) === '1'
      } catch {
        return false
      }
    }

    function writeCollapsed(value) {
      try {
        window.localStorage.setItem(STORAGE_KEY, value ? '1' : '0')
      } catch {
        /* private mode or storage disabled: collapse still works per page */
      }
    }

    function readSubagentMode() {
      try {
        return window.localStorage.getItem(SUBAGENT_MODE_KEY) === 'flat' ? 'flat' : 'merge'
      } catch {
        return 'merge'
      }
    }

    function writeSubagentMode(mode) {
      try {
        window.localStorage.setItem(SUBAGENT_MODE_KEY, mode)
      } catch {
        /* private mode or storage disabled: the choice still holds for this page */
      }
    }

    function readExpandedParents() {
      try {
        const parsed = JSON.parse(window.localStorage.getItem(EXPANDED_KEY) || '[]')
        return new Set(Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : [])
      } catch {
        return new Set()
      }
    }

    function writeExpandedParents(expanded) {
      try {
        window.localStorage.setItem(EXPANDED_KEY, JSON.stringify([...expanded].slice(-100)))
      } catch {
        /* private mode or storage disabled: expansion still works per page */
      }
    }

    function readRetained() {
      try {
        let raw = window.localStorage.getItem(RETAINED_KEY)
        if (raw === null) {
          const legacy = window.localStorage.getItem(LEGACY_PINNED_KEY)
          if (legacy !== null) {
            raw = legacy
            try {
              window.localStorage.setItem(RETAINED_KEY, legacy)
              window.localStorage.removeItem(LEGACY_PINNED_KEY)
            } catch {
              /* keep reading the legacy value when storage is read-only */
            }
          }
        }
        const parsed = JSON.parse(raw || '[]')
        return new Set(Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string').slice(-100) : [])
      } catch {
        return new Set()
      }
    }

    function writeRetained(retained) {
      try {
        window.localStorage.setItem(RETAINED_KEY, JSON.stringify([...retained].slice(-100)))
        try {
          window.localStorage.removeItem(LEGACY_PINNED_KEY)
        } catch {
          /* the new preference is already saved */
        }
      } catch {
        /* private mode or storage disabled: temporary retention still works per page */
      }
    }

    function pendingLabel(interaction) {
      const kind = interaction && typeof interaction === 'object' ? interaction.kind : undefined
      if (kind === 'approval') return '待审批'
      if (kind === 'plan-review') return '待审计划'
      if (kind === 'question') return '待回答'
      return '待处理'
    }

    function approvalOf(status) {
      const interaction = status && status.pendingInteraction
      if (!interaction || typeof interaction !== 'object' || interaction.kind !== 'approval') return null
      if (typeof interaction.answer !== 'function' || interaction.answerable === false) return null
      const key = typeof interaction.key === 'string' && interaction.key
        ? interaction.key
        : (typeof interaction.callId === 'string' && interaction.callId ? interaction.callId : 'approval')
      return { interaction, key }
    }

    function cycleDirection(event) {
      if (!event || event.altKey !== true || event.ctrlKey || event.metaKey || event.shiftKey) return 0
      if (event.isComposing === true || event.keyCode === 229 || event.repeat === true) return 0
      const code = typeof event.code === 'string' ? event.code : ''
      if (code === 'KeyJ') return 1
      if (code === 'KeyK') return -1
      if (!code) {
        const key = String(event.key || '').toLowerCase()
        if (key === 'j') return 1
        if (key === 'k') return -1
      }
      return 0
    }

    function nextRowId(rows, selectedId, direction) {
      if (!Array.isArray(rows) || rows.length === 0) return null
      const index = rows.findIndex((row) => row.id === selectedId)
      if (index === -1) return rows[direction > 0 ? 0 : rows.length - 1].id
      return rows[(index + direction + rows.length) % rows.length].id
    }

    function collectRows(uiWorkspace, statusStore) {
      const sessionsSnap = snapshotOf(uiWorkspace && uiWorkspace.sessions && uiWorkspace.sessions.list)
      const workspacesSnap = snapshotOf(uiWorkspace && uiWorkspace.workspaces && uiWorkspace.workspaces.list)
      const statusMap = snapshotOf(statusStore)
      if (!sessionsSnap || !sessionsSnap.byId || !statusMap) return []
      const archived = new Set(Array.isArray(workspacesSnap && workspacesSnap.archivedSessionIds) ? workspacesSnap.archivedSessionIds : [])
      const ids = Array.isArray(sessionsSnap.ids) ? sessionsSnap.ids : Object.keys(sessionsSnap.byId)
      const statusOf = (id) => {
        try {
          if (typeof statusMap.get === 'function') return statusMap.get(id)
          return statusMap[id]
        } catch {
          return undefined
        }
      }
      const rows = []
      for (const id of ids) {
        const session = sessionsSnap.byId[id]
        if (!session || session.blank || archived.has(id)) continue
        const status = statusOf(id)
        if (!status) continue
        const running = status.running === true || session.running === true
        const pending = Boolean(status.pendingInteraction)
        const unread = status.completionUnread === true
        if (!running && !pending && !unread) continue
        let kind
        let label
        let rank
        if (pending) {
          kind = 'attention'
          label = pendingLabel(status.pendingInteraction)
          rank = 0
        } else if (running) {
          kind = 'running'
          label = '运行中'
          rank = 1
        } else if (status.completionFailed) {
          kind = 'error'
          label = '出错未读'
          rank = 2
        } else {
          kind = 'done'
          label = '刚完成'
          rank = 3
        }
        const approval = pending ? approvalOf(status) : null
        rows.push({
          id,
          title: session.displayTitle || session.title || id,
          kind,
          label,
          rank,
          sub: session.origin === 'subagent',
          parentId: typeof session.parentId === 'string' ? session.parentId : undefined,
          approval: approval !== null,
          actionKey: approval ? approval.key : null,
          pending: approval ? approval.interaction : null,
          updatedAt: typeof session.updatedAt === 'number' ? session.updatedAt : 0,
        })
      }
      rows.sort(compareRows)
      return rows
    }

    function compareRows(a, b) {
      return a.rank - b.rank || b.updatedAt - a.updatedAt || String(a.id).localeCompare(String(b.id))
    }

    /** Walk parentId from a subagent to the main (or side) conversation that owns it. */
    function mainAncestor(summary, byId, archived) {
      if (!summary || summary.origin !== 'subagent') return null
      let current = summary
      let rootId = typeof summary.id === 'string' ? summary.id : null
      const seen = new Set()
      let guard = 0
      while (current && current.origin === 'subagent' && typeof current.parentId === 'string' && guard < 64) {
        if (seen.has(current.parentId)) return null
        seen.add(current.parentId)
        const parentId = current.parentId
        const parent = byId[parentId]
        if (!parent) return null
        rootId = parentId
        current = parent
        guard += 1
      }
      if (!current || current.origin === 'subagent' || typeof rootId !== 'string') return null
      if (current.blank || archived.has(rootId)) return null
      return rootId
    }

    function pickChildAttention(children) {
      const candidates = children.filter((child) => child.kind === 'attention')
      if (candidates.length === 0) return null
      return [...candidates].sort((a, b) =>
        (Number(b.approval === true) - Number(a.approval === true)) || compareRows(a, b))[0]
    }

    /** Build a row from a session summary plus its live status, including idle (no active state). */
    function rowForSession(id, summary, status) {
      const info = status && typeof status === 'object' ? status : {}
      const pending = info.pendingInteraction
      let kind = 'idle'
      let label = ''
      let rank = 4
      let approval = null
      if (pending) {
        kind = 'attention'
        label = pendingLabel(pending)
        rank = 0
        approval = approvalOf(info)
      } else if (info.running) {
        kind = 'running'
        label = '运行中'
        rank = 1
      } else if (info.completionFailed) {
        kind = 'error'
        label = '出错未读'
        rank = 2
      } else if (info.completionUnread) {
        kind = 'done'
        label = '刚完成'
        rank = 3
      }
      return {
        id,
        title: summary.displayTitle || summary.title || id,
        kind,
        label,
        rank,
        sub: summary.origin === 'subagent',
        parentId: typeof summary.parentId === 'string' ? summary.parentId : undefined,
        approval: approval !== null,
        actionKey: approval ? approval.key : null,
        pending: approval ? approval.interaction : null,
        updatedAt: typeof summary.updatedAt === 'number' ? summary.updatedAt : 0,
        pinned: false,
      }
    }

    function comparePinnedRows(a, b) {
      return Number(b.pinned === true) - Number(a.pinned === true) || compareRows(a, b)
    }

    function branchPinned(row) {
      return row.pinned === true || (Array.isArray(row.children) && row.children.some((child) => child.pinned === true))
    }

    /**
     * Build the rows the group actually draws.
     * - flat: every active session on its own line (the original layout).
     * - merge: subagents roll up into their main conversation; a parent is
     *   pulled in by a running or waiting child, never by an unread completion
     *   alone. Expanded parents place their children right below them.
     */
    function buildRows(uiWorkspace, statusStore, mode, expanded, selectedId, pinned) {
      const pinnedSet = pinned && typeof pinned.has === 'function' ? pinned : new Set()
      const raw = collectRows(uiWorkspace, statusStore)
      const sessionsSnap = snapshotOf(uiWorkspace && uiWorkspace.sessions && uiWorkspace.sessions.list)
      const workspacesSnap = snapshotOf(uiWorkspace && uiWorkspace.workspaces && uiWorkspace.workspaces.list)
      const byId = (sessionsSnap && sessionsSnap.byId) || {}
      const archived = new Set(Array.isArray(workspacesSnap && workspacesSnap.archivedSessionIds)
        ? workspacesSnap.archivedSessionIds
        : [])
      const statusMap = snapshotOf(statusStore)
      const statusOf = (id) => {
        try {
          if (statusMap && typeof statusMap.get === 'function') return statusMap.get(id)
          return statusMap ? statusMap[id] : undefined
        } catch {
          return undefined
        }
      }
      const allRows = raw.map((row) => ({ ...row, pinned: pinnedSet.has(row.id) }))
      const listed = new Set(allRows.map((row) => row.id))
      // Pinned sessions stay in the group even when they are no longer active.
      for (const id of pinnedSet) {
        if (typeof id !== 'string' || listed.has(id)) continue
        const summary = byId[id]
        if (!summary || summary.blank || archived.has(id)) continue
        const row = rowForSession(id, summary, statusOf(id))
        row.pinned = true
        allRows.push(row)
        listed.add(id)
      }
      const expandable = mode === 'merge' && expanded && typeof expanded.has === 'function' ? expanded : null
      if (!expandable) {
        // Flat mode does not bind a subagent to its parent at all, so every
        // row sits flush left. Indentation only exists inside merge mode.
        return allRows.map((row) => ({
          ...row, indent: false, subCount: 0, subRunning: 0, subAttention: 0, subDone: 0, children: [], expanded: false,
        })).sort(comparePinnedRows)
      }
      const selectedSubSummary = typeof selectedId === 'string' && byId[selectedId] && byId[selectedId].origin === 'subagent'
        ? byId[selectedId]
        : null
      const selectedRootId = selectedSubSummary ? mainAncestor(selectedSubSummary, byId, archived) : null
      const grouped = new Map()
      const top = []
      for (const row of allRows) {
        if (row.sub) {
          const rootId = mainAncestor(byId[row.id], byId, archived)
          if (rootId && rootId !== row.id) {
            const list = grouped.get(rootId) || []
            list.push(row)
            grouped.set(rootId, list)
            continue
          }
        }
        top.push({ ...row })
      }
      // While a subagent is the session on screen, keep it listed under its
      // parent in every state (running, waiting, finished, failed, or idle).
      if (selectedRootId && selectedId !== selectedRootId) {
        const list = grouped.get(selectedRootId) || []
        if (!list.some((row) => row.id === selectedId)) {
          const selectedRow = rowForSession(selectedId, selectedSubSummary, statusOf(selectedId))
          selectedRow.pinned = pinnedSet.has(selectedId)
          list.push(selectedRow)
          grouped.set(selectedRootId, list)
        }
      }
      const topById = new Map(top.map((row) => [row.id, row]))
      for (const [rootId, childList] of grouped) {
        const children = [...childList].sort(comparePinnedRows)
        const parentSummary = byId[rootId]
        let row = topById.get(rootId)
        if (!row) {
          if (!parentSummary) continue
          row = {
            id: rootId,
            title: parentSummary.displayTitle || parentSummary.title || rootId,
            kind: null,
            label: '',
            rank: 99,
            approval: false,
            actionKey: null,
            pending: null,
            sub: false,
            parentId: parentSummary.parentId,
            updatedAt: typeof parentSummary.updatedAt === 'number' ? parentSummary.updatedAt : 0,
          }
        }
        const runningChildren = children.filter((child) => child.kind === 'running')
        const attentionChildren = children.filter((child) => child.kind === 'attention')
        const doneChildren = children.filter((child) => child.kind === 'done' || child.kind === 'error')
        const hasFocusedChild = (typeof selectedId === 'string' && children.some((child) => child.id === selectedId))
          || children.some((child) => child.pinned === true)
        const ownKind = row.kind
        let nextKind = ownKind
        let label = row.label
        let rank = row.rank
        let pending = row.pending
        let approval = row.approval
        let actionKey = row.actionKey
        if (ownKind !== 'attention' && attentionChildren.length > 0) {
          const source = pickChildAttention(attentionChildren)
          nextKind = 'attention'
          label = source.label
          rank = 0
          pending = source.pending
          approval = source.approval
          actionKey = source.actionKey
        } else if (ownKind !== 'attention' && (ownKind === 'running' || runningChildren.length > 0)) {
          nextKind = 'running'
          // A parent that is only active because a subagent runs keeps the
          // running dot but does not claim it is running itself.
          label = ownKind === 'running' ? '运行中' : ''
          rank = 1
          pending = null
          approval = false
          actionKey = null
        }
        if (ownKind === null && nextKind === null) {
          if (!hasFocusedChild) continue
          nextKind = 'idle'
          label = ''
          rank = 4
          pending = null
          approval = false
          actionKey = null
        }
        const updatedAt = Math.max(row.updatedAt, ...children.map((child) => child.updatedAt))
        const merged = {
          ...row,
          kind: nextKind,
          label,
          rank,
          pending,
          approval,
          actionKey,
          updatedAt,
          subCount: children.length,
          subRunning: runningChildren.length,
          subAttention: attentionChildren.length,
          subDone: doneChildren.length,
          children,
          pinned: row.pinned === true,
        }
        if (topById.has(rootId)) Object.assign(row, merged)
        else {
          top.push(merged)
          topById.set(rootId, merged)
        }
      }
      top.sort((a, b) => Number(branchPinned(b)) - Number(branchPinned(a)) || compareRows(a, b))
      const rows = []
      for (const row of top) {
        const expandedRow = row.subCount > 0 && (expandable.has(row.id)
          || (typeof selectedId === 'string' && row.children.some((child) => child.id === selectedId))
          || row.children.some((child) => child.pinned === true))
        rows.push({
          ...row,
          indent: false,
          subCount: row.subCount || 0,
          subRunning: row.subRunning || 0,
          subAttention: row.subAttention || 0,
          subDone: row.subDone || 0,
          children: row.children || [],
          expanded: expandedRow,
        })
        if (expandedRow) {
          for (const child of row.children) {
            rows.push({ ...child, child: true, indent: true, subCount: 0, children: [], expanded: false })
          }
        }
      }
      return rows
    }

    function apply(ctx) {
      // A client hot reload can execute this bundle again before the previous
      // fiber's effect cleanup runs. Keep one live group per window; dispose our
      // predecessor and hide/remove any older duplicates left in the DOM.
      try {
        const previous = window[INSTANCE_KEY]
        if (previous && typeof previous.dispose === 'function') previous.dispose()
      } catch {
        /* never block a fresh mount on an old instance */
      }
      try {
        if (typeof document !== 'undefined') {
          const leftovers = document.querySelectorAll('[data-dsa-group],[data-dsa-menu],[data-dsa-style],[data-dsa-archive-popover],[data-dsa-row-menu],[data-dsa-toast],[data-dsa-live]')
          for (let i = 0; i < leftovers.length; i += 1) {
            const stale = leftovers[i]
            if (stale.hasAttribute('data-dsa-group') || stale.hasAttribute('data-dsa-menu')) {
              stale.setAttribute('data-dsa-stale', '')
            }
            if (stale.parentNode) stale.parentNode.removeChild(stale)
          }
        }
      } catch {
        /* a leftover node that cannot be removed must not block mounting */
      }
      ctx.effect(() => {
        if (typeof document === 'undefined' || !document.body) return undefined
        const uiWorkspace = getService(ctx, 'uiWorkspace')
        const uiSession = getService(ctx, 'uiSession')
        const statusStore = (uiSession && uiSession.sessionStatus) || getService(ctx, 'uiSession.sessionStatus')

        let disposed = false
        let rafId = 0
        let group = null
        let head = null
        let countEl = null
        let chevronEl = null
        let listEl = null
        let collapsed = readCollapsed()
        let subagentMode = readSubagentMode()
        const expandedParents = readExpandedParents()
        const pinned = readRetained()
        let retained = null
        let menuEl = null
        let menuOpen = false
        let confirmEl = null
        let confirmId = null
        let focusConfirmOnRender = false
        let restoreArchiveFocusId = null
        let rowMenuEl = null
        let rowMenuId = null
        let rowMenuTrigger = null
        let focusRowMenuOnRender = false
        let toastEl = null
        let liveEl = null
        let toast = null
        let toastTimerId = 0
        let timerId = 0
        let orderObserver = null
        let observedParent = null
        const rowNodes = new Map()
        const rowData = new Map()
        const busy = new Map()
        const approvalErrors = new Map()
        const archiveBusy = new Set()
        const archiveConfirm = new Map()
        const archiveErrors = new Map()
        let renderedRows = []
        const cleanups = []

        const style = document.createElement('style')
        style.setAttribute('data-dsa-style', NS)
        style.textContent = CSS
        document.head.appendChild(style)
        cleanups.push(() => {
          try {
            style.remove()
          } catch {
            /* already removed */
          }
        })

        function directChildMatching(parent, selector) {
          const children = parent && parent.children
          if (!children) return null
          for (let i = 0; i < children.length; i += 1) {
            const child = children[i]
            if (child && typeof child.matches === 'function' && child.matches(selector)) return child
          }
          return null
        }

        function placeGroup(parent, anchor) {
          if (!parent || !group) return false
          const host = directChildMatching(parent, PINNED_HOST_SELECTOR)
          if (host) {
            if (group.parentNode !== parent || group.previousElementSibling !== host) {
              parent.insertBefore(group, host.nextSibling)
            }
            return true
          }
          if (anchor && anchor.parentNode === parent) {
            if (group.parentNode !== parent || group.nextSibling !== anchor) {
              parent.insertBefore(group, anchor)
            }
            return true
          }
          return false
        }

        function stabilizeGroupOrder(parent) {
          if (disposed || !group || !parent) return
          try {
            if (directChildMatching(parent, PINNED_HOST_SELECTOR)) {
              placeGroup(parent, null)
            } else if (group.parentNode === parent) {
              const anchor = findAnchor()
              if (anchor && anchor.parentNode === parent) placeGroup(parent, anchor)
            }
          } catch {
            /* the host may be between layouts; the next render retries */
          }
        }

        function observeGroupOrder(parent) {
          if (!parent) return
          if (orderObserver && observedParent === parent) return
          if (orderObserver) {
            try {
              orderObserver.disconnect()
            } catch {
              /* already detached */
            }
            orderObserver = null
          }
          observedParent = parent
          if (typeof window.MutationObserver !== 'function') return
          try {
            orderObserver = new window.MutationObserver(() => {
              if (disposed || !group || group.parentNode !== parent) return
              stabilizeGroupOrder(parent)
            })
            orderObserver.observe(parent, { childList: true })
          } catch {
            orderObserver = null
            observedParent = null
          }
        }

        function ensureGroup(anchor) {
          if (!group) {
            group = document.createElement('div')
            group.setAttribute('data-dsa-group', '')
            group.setAttribute('role', 'group')
            group.setAttribute('aria-label', '进行中')

            head = document.createElement('button')
            head.type = 'button'
            head.setAttribute('data-dsa-head', '')
            const chevron = document.createElement('span')
            chevron.setAttribute('data-dsa-chevron', '')
            chevron.setAttribute('aria-hidden', 'true')
            chevronEl = chevron
            const mark = document.createElement('span')
            mark.setAttribute('data-dsa-mark', '')
            mark.setAttribute('aria-hidden', 'true')
            const label = document.createElement('span')
            label.setAttribute('data-dsa-label', '')
            label.textContent = '进行中'
            const count = document.createElement('span')
            count.setAttribute('data-dsa-count', '')
            countEl = count
            head.appendChild(mark)
            head.appendChild(label)
            head.appendChild(count)
            head.appendChild(chevron)
            head.addEventListener('click', () => {
              collapsed = !collapsed
              writeCollapsed(collapsed)
              render()
            })
            head.addEventListener('contextmenu', (event) => {
              if (event && typeof event.preventDefault === 'function') event.preventDefault()
              if (event && typeof event.stopPropagation === 'function') event.stopPropagation()
              openMenuAt(Number(event && event.clientX) || 0, Number(event && event.clientY) || 0, false)
            })
            head.addEventListener('keydown', (event) => {
              if (!event || event.target !== head) return
              const menuKey = event.key === 'ContextMenu' || (event.shiftKey === true && event.key === 'F10')
              if (!menuKey) return
              if (typeof event.preventDefault === 'function') event.preventDefault()
              if (typeof event.stopPropagation === 'function') event.stopPropagation()
              const rect = head.getBoundingClientRect ? head.getBoundingClientRect() : null
              openMenuAt(Math.round(rect ? rect.left : 0), Math.round(rect ? rect.bottom + 4 : 0), true)
            })

            listEl = document.createElement('div')
            listEl.setAttribute('data-dsa-list', '')
            listEl.setAttribute('role', 'group')

            group.appendChild(head)
            group.appendChild(listEl)
          }
          const parent = anchor && anchor.parentNode
          if (parent) {
            try {
              placeGroup(parent, anchor)
              observeGroupOrder(parent)
            } catch {
              /* the sidebar may be between layouts; retry on the next tick */
            }
          }
          return group
        }

        function updateMenuChecks() {
          if (!menuEl) return
          const items = menuEl.querySelectorAll('[data-dsa-mode]')
          for (let i = 0; i < items.length; i += 1) {
            const item = items[i]
            const active = item.getAttribute('data-dsa-mode') === subagentMode
            item.setAttribute('aria-checked', active ? 'true' : 'false')
            const check = item.querySelector('[data-dsa-check]')
            if (check) check.hidden = !active
          }
        }

        function setSubagentMode(mode) {
          if (mode !== 'merge' && mode !== 'flat') return
          subagentMode = mode
          writeSubagentMode(mode)
          closeMenu(true)
          render()
        }

        function toggleExpanded(id) {
          if (expandedParents.has(id)) expandedParents.delete(id)
          else {
            expandedParents.add(id)
            while (expandedParents.size > 100) {
              const oldest = expandedParents.values().next().value
              expandedParents.delete(oldest)
            }
          }
          writeExpandedParents(expandedParents)
          render()
        }

        function togglePin(id) {
          if (typeof id !== 'string') return
          if (pinned.has(id)) pinned.delete(id)
          else {
            pinned.add(id)
            while (pinned.size > 100) pinned.delete(pinned.values().next().value)
          }
          writeRetained(pinned)
          render()
        }

        function archiveActivityLines(activity) {
          if (!Array.isArray(activity) || activity.length === 0) return []
          const names = { turn: '当前回合', subagent: '子代理', job: '后台任务', schedule: '定时任务' }
          const lines = []
          for (const entry of activity) {
            const kind = entry && entry.kind
            const items = entry && Array.isArray(entry.items) ? entry.items : []
            const name = names[kind] || String(kind || '运行中的工作')
            if (items.length === 0) {
              lines.push(name)
              continue
            }
            const labels = []
            for (const item of items) {
              if (!item) continue
              const label = typeof item === 'string'
                ? item
                : (typeof item.label === 'string' && item.label
                  ? item.label
                  : (item.id !== undefined && item.id !== null ? String(item.id) : ''))
              if (label) labels.push(label)
            }
            const shown = labels.slice(0, 4)
            let detail = shown.join('、')
            if (labels.length > shown.length) detail += ' 等 ' + labels.length + ' 项'
            else if (!detail) detail = items.length + ' 项'
            lines.push(name + '：' + detail)
          }
          return lines
        }

        function archiveActivityText(activity) {
          return archiveActivityLines(activity).join('；')
        }

        function archiveRefusal(reason) {
          if (!reason || reason instanceof Error === false || reason.name !== 'WorkspaceArchiveError') return null
          const rpcError = reason.rpcError
          if (!rpcError || rpcError.code !== 'workspace/session-active') return null
          const activity = rpcError.details && Array.isArray(rpcError.details.activity) ? rpcError.details.activity : []
          return archiveActivityLines(activity)
        }

        function placeNear(el, anchor, gap, align) {
          const ar = anchor && typeof anchor.getBoundingClientRect === 'function'
            ? anchor.getBoundingClientRect()
            : { left: 8, right: 308, top: 8, bottom: 34 }
          const er = el && typeof el.getBoundingClientRect === 'function'
            ? el.getBoundingClientRect()
            : { width: 280, height: 150 }
          const vw = Number(window.innerWidth) || 0
          const vh = Number(window.innerHeight) || 0
          const w = er.width || 280
          const h = er.height || 150
          let left = align === 'right' ? ar.right - w : ar.left
          if (left < 8) left = 8
          if (vw > 0 && left + w > vw - 8) left = Math.max(8, vw - w - 8)
          let top = ar.bottom + gap
          if (vh > 0 && top + h > vh - 8) top = Math.max(8, ar.top - h - gap)
          el.style.left = Math.round(left) + 'px'
          el.style.top = Math.round(top) + 'px'
        }

        function ensureConfirmEl() {
          if (confirmEl) return confirmEl
          confirmEl = document.createElement('div')
          confirmEl.setAttribute('data-dsa-archive-popover', '')
          confirmEl.setAttribute('role', 'dialog')
          confirmEl.setAttribute('aria-modal', 'false')
          confirmEl.setAttribute('aria-labelledby', 'dsh-sidebar-active-confirm-title')
          confirmEl.setAttribute('aria-describedby', 'dsh-sidebar-active-confirm-desc')
          confirmEl.hidden = true
          const title = document.createElement('div')
          title.id = 'dsh-sidebar-active-confirm-title'
          title.setAttribute('data-dsa-pop-title', '')
          const desc = document.createElement('div')
          desc.id = 'dsh-sidebar-active-confirm-desc'
          desc.setAttribute('data-dsa-pop-desc', '')
          const list = document.createElement('ul')
          list.setAttribute('data-dsa-pop-activity', '')
          const error = document.createElement('div')
          error.setAttribute('data-dsa-pop-error', '')
          error.setAttribute('role', 'alert')
          error.hidden = true
          const actions = document.createElement('div')
          actions.setAttribute('data-dsa-pop-actions', '')
          const cancel = document.createElement('button')
          cancel.type = 'button'
          cancel.setAttribute('data-dsa-archive-cancel', '')
          cancel.textContent = '取消'
          cancel.addEventListener('click', () => {
            if (confirmId !== null) cancelArchive(confirmId)
          })
          const confirm = document.createElement('button')
          confirm.type = 'button'
          confirm.setAttribute('data-dsa-archive-confirm', '')
          confirm.textContent = '停止并归档'
          confirm.addEventListener('click', () => {
            if (confirmId !== null) runArchive(confirmId, true)
          })
          actions.appendChild(cancel)
          actions.appendChild(confirm)
          confirmEl.appendChild(title)
          confirmEl.appendChild(desc)
          confirmEl.appendChild(list)
          confirmEl.appendChild(error)
          confirmEl.appendChild(actions)
          document.body.appendChild(confirmEl)
          return confirmEl
        }

        function renderArchiveConfirm(rows) {
          const el = ensureConfirmEl()
          const row = confirmId !== null ? rows.find((item) => item.id === confirmId) : null
          if (!row || !archiveConfirm.has(confirmId)) {
            el.hidden = true
            el.removeAttribute('data-session-id')
            focusConfirmOnRender = false
            return
          }
          const lines = archiveConfirm.get(confirmId) || []
          const busy = archiveBusy.has(confirmId)
          const error = archiveErrors.get(confirmId) || null
          el.setAttribute('data-session-id', confirmId)
          el.querySelector('[data-dsa-pop-title]').textContent = '停止并归档「' + row.title + '」？'
          el.querySelector('[data-dsa-pop-desc]').textContent = lines.length > 0
            ? '以下工作还在进行，归档前会先停止：'
            : '该会话仍有正在运行的工作，归档前会先停止：'
          const list = el.querySelector('[data-dsa-pop-activity]')
          list.textContent = ''
          list.hidden = lines.length === 0
          for (const line of lines) {
            const li = document.createElement('li')
            li.textContent = line
            list.appendChild(li)
          }
          const errorEl = el.querySelector('[data-dsa-pop-error]')
          errorEl.hidden = !error
          errorEl.textContent = error ? '归档失败：' + error : ''
          const cancel = el.querySelector('[data-dsa-archive-cancel]')
          const confirm = el.querySelector('[data-dsa-archive-confirm]')
          cancel.disabled = busy
          cancel.setAttribute('aria-label', '取消归档 ' + row.title)
          confirm.disabled = busy
          confirm.textContent = busy ? '处理中…' : '停止并归档'
          confirm.setAttribute('aria-label', '停止正在运行的工作并归档 ' + row.title)
          const anchor = rowNodes.get(row.id)
          el.hidden = false
          placeNear(el, anchor, 6, 'right')
          if (focusConfirmOnRender && !busy) {
            focusConfirmOnRender = false
            try {
              cancel.focus()
            } catch {
              /* focus may be unavailable in a detached view */
            }
          }
        }

        function ensureToastEl() {
          if (toastEl) return toastEl
          toastEl = document.createElement('div')
          toastEl.setAttribute('data-dsa-toast', '')
          toastEl.setAttribute('role', 'status')
          toastEl.setAttribute('aria-live', 'polite')
          toastEl.hidden = true
          const text = document.createElement('span')
          text.setAttribute('data-dsa-toast-text', '')
          const undo = document.createElement('button')
          undo.type = 'button'
          undo.setAttribute('data-dsa-undo', '')
          undo.textContent = '撤销'
          undo.addEventListener('click', () => undoLastArchive())
          const close = document.createElement('button')
          close.type = 'button'
          close.setAttribute('data-dsa-toast-close', '')
          close.setAttribute('aria-label', '关闭提示')
          close.textContent = '×'
          close.addEventListener('click', () => dismissToast())
          toastEl.appendChild(text)
          toastEl.appendChild(undo)
          toastEl.appendChild(close)
          document.body.appendChild(toastEl)
          return toastEl
        }

        function renderToast() {
          const el = ensureToastEl()
          if (!toast) {
            el.hidden = true
            return
          }
          const textEl = el.querySelector('[data-dsa-toast-text]')
          const undo = el.querySelector('[data-dsa-undo]')
          const close = el.querySelector('[data-dsa-toast-close]')
          if (toast.phase === 'undoing') textEl.textContent = '正在取消归档「' + toast.title + '」…'
          else if (toast.phase === 'undone') textEl.textContent = '已取消归档「' + toast.title + '」'
          else if (toast.phase === 'error') textEl.textContent = '撤销失败：' + toast.error
          else textEl.textContent = '已归档「' + toast.title + '」'
          undo.hidden = toast.phase === 'undone'
          undo.disabled = toast.phase === 'undoing'
          if (toast.phase === 'undoing') undo.textContent = '撤销中…'
          else if (toast.phase === 'error') undo.textContent = '重试'
          else undo.textContent = '撤销'
          close.disabled = toast.phase === 'undoing'
          el.hidden = false
        }

        function armToastHide(ms) {
          if (toastTimerId) window.clearTimeout(toastTimerId)
          toastTimerId = window.setTimeout(() => {
            toastTimerId = 0
            if (toast && (toast.phase === 'archived' || toast.phase === 'undone')) {
              toast = null
              renderToast()
            }
          }, ms)
        }

        function announce(message) {
          if (!message) return
          if (!liveEl) {
            liveEl = document.createElement('div')
            liveEl.setAttribute('data-dsa-live', '')
            liveEl.setAttribute('role', 'status')
            liveEl.setAttribute('aria-live', 'polite')
            liveEl.setAttribute('aria-atomic', 'true')
            document.body.appendChild(liveEl)
          }
          liveEl.textContent = message
        }

        function showUndoToast(id, title) {
          if (toastTimerId) {
            window.clearTimeout(toastTimerId)
            toastTimerId = 0
          }
          toast = { id, title, phase: 'archived', error: '' }
          renderToast()
          armToastHide(8000)
          announce('已归档 ' + title)
        }

        function dismissToast() {
          if (toast && toast.phase === 'undoing') return
          if (toastTimerId) {
            window.clearTimeout(toastTimerId)
            toastTimerId = 0
          }
          toast = null
          renderToast()
        }

        function undoLastArchive() {
          if (!toast || toast.phase === 'undoing') return
          const current = toast
          if (!uiWorkspace || typeof uiWorkspace.unarchiveSession !== 'function') {
            current.phase = 'error'
            current.error = '当前环境不支持取消归档'
            renderToast()
            announce('撤销归档失败：' + current.error)
            return
          }
          if (toastTimerId) {
            window.clearTimeout(toastTimerId)
            toastTimerId = 0
          }
          current.phase = 'undoing'
          current.error = ''
          renderToast()
          let result
          try {
            result = uiWorkspace.unarchiveSession(current.id)
          } catch (error) {
            result = Promise.reject(error)
          }
          Promise.resolve(result).then(() => {
            if (toast !== current) return
            current.phase = 'undone'
            renderToast()
            armToastHide(4000)
            announce('已取消归档 ' + current.title)
          }, (error) => {
            if (toast !== current) return
            current.phase = 'error'
            current.error = error && typeof error.message === 'string' && error.message ? error.message : '操作失败'
            renderToast()
            announce('撤销归档失败：' + current.error)
          })
        }

        function ensureRowMenuEl() {
          if (rowMenuEl) return rowMenuEl
          rowMenuEl = document.createElement('div')
          rowMenuEl.setAttribute('data-dsa-row-menu', '')
          rowMenuEl.setAttribute('role', 'menu')
          rowMenuEl.hidden = true
          document.body.appendChild(rowMenuEl)
          return rowMenuEl
        }

        function closeRowMenu(returnFocus) {
          const trigger = rowMenuTrigger
          if (rowMenuEl) rowMenuEl.hidden = true
          rowMenuId = null
          rowMenuTrigger = null
          focusRowMenuOnRender = false
          if (returnFocus === true && trigger && typeof trigger.focus === 'function') {
            try {
              trigger.focus()
            } catch {
              /* trigger may have been removed */
            }
          }
        }

        function renderRowMenu(rows) {
          if (rowMenuId === null) {
            if (rowMenuEl) rowMenuEl.hidden = true
            return
          }
          const row = rows.find((item) => item.id === rowMenuId)
          if (!row) {
            closeRowMenu(false)
            return
          }
          const el = ensureRowMenuEl()
          el.textContent = ''
          el.setAttribute('data-session-id', row.id)
          const addItem = (action, label, disabled) => {
            const item = document.createElement('button')
            item.type = 'button'
            item.setAttribute('role', 'menuitem')
            item.setAttribute('data-dsa-row-menu-item', action)
            item.textContent = label
            item.disabled = Boolean(disabled)
            item.addEventListener('click', (event) => {
              if (event && typeof event.stopPropagation === 'function') event.stopPropagation()
              if (event && typeof event.preventDefault === 'function') event.preventDefault()
              closeRowMenu(false)
              if (action === 'pin') togglePin(row.id)
              else if (action === 'archive') runArchive(row.id, false)
            })
            el.appendChild(item)
            return item
          }
          addItem('pin', row.pinned ? '取消暂留' : '暂留到进行中', false)
          addItem('archive', '归档会话', Boolean(row.archiveBusy))
          el.hidden = false
          placeNear(el, rowMenuTrigger, 4, 'right')
          if (focusRowMenuOnRender) {
            focusRowMenuOnRender = false
            const first = el.querySelector('[data-dsa-row-menu-item]:not(:disabled)')
            if (first) {
              try {
                first.focus()
              } catch {
                /* focus may be unavailable */
              }
            }
          }
        }

        function openRowMenu(id, trigger) {
          closeMenu(false)
          if (confirmId !== null) dismissConfirmSilently()
          rowMenuId = id
          rowMenuTrigger = trigger || null
          focusRowMenuOnRender = true
          renderRowMenu(renderedRows)
        }

        function dismissConfirmSilently() {
          if (confirmId === null) return
          archiveConfirm.delete(confirmId)
          archiveErrors.delete(confirmId)
          confirmId = null
          focusConfirmOnRender = false
          if (confirmEl) confirmEl.hidden = true
        }

        function runArchive(id, stopActivity) {
          if (typeof id !== 'string' || archiveBusy.has(id)) return
          if (!uiWorkspace || typeof uiWorkspace.archiveSession !== 'function') {
            archiveErrors.set(id, '当前环境不支持归档')
            render()
            return
          }
          const title = (rowData.get(id) && rowData.get(id).title) || id
          archiveBusy.add(id)
          archiveErrors.delete(id)
          render()
          let result
          try {
            result = stopActivity === true
              ? uiWorkspace.archiveSession(id, { stopActivity: true })
              : uiWorkspace.archiveSession(id)
          } catch (error) {
            result = Promise.reject(error)
          }
          Promise.resolve(result).then(() => {
            archiveBusy.delete(id)
            archiveConfirm.delete(id)
            archiveErrors.delete(id)
            if (confirmId === id) confirmId = null
            if (retained !== null && retained.id === id) retained = null
            showUndoToast(id, title)
            schedule()
          }, (error) => {
            archiveBusy.delete(id)
            const lines = archiveRefusal(error)
            if (Array.isArray(lines) && stopActivity !== true) {
              archiveConfirm.clear()
              archiveConfirm.set(id, lines)
              confirmId = id
              focusConfirmOnRender = true
              render()
            } else {
              const message = error && typeof error.message === 'string' && error.message ? error.message : '操作失败'
              archiveErrors.set(id, message)
              announce('归档失败：' + message)
              if (confirmId === id) render()
              else schedule()
            }
          })
        }

        function cancelArchive(id) {
          if (typeof id !== 'string') id = confirmId
          if (!id || archiveBusy.has(id)) return
          archiveConfirm.delete(id)
          archiveErrors.delete(id)
          if (confirmId === id) confirmId = null
          focusConfirmOnRender = false
          restoreArchiveFocusId = id
          render()
        }

        function ensureMenu() {
          if (menuEl) return menuEl
          menuEl = document.createElement('div')
          menuEl.setAttribute('data-dsa-menu', '')
          menuEl.setAttribute('data-menu-material', 'translucent')
          menuEl.setAttribute('role', 'menu')
          menuEl.setAttribute('aria-label', '子代理显示方式')
          menuEl.hidden = true
          const material = document.createElement('div')
          material.setAttribute('data-dsa-menu-material', '')
          material.setAttribute('aria-hidden', 'true')
          menuEl.appendChild(material)
          for (const [mode, label] of [['merge', '归并到主会话'], ['flat', '子代理单独显示']]) {
            const item = document.createElement('button')
            item.type = 'button'
            item.setAttribute('role', 'menuitemradio')
            item.setAttribute('data-dsa-mode', mode)
            item.setAttribute('aria-checked', 'false')
            item.setAttribute('data-dsa-menu-item', '')
            const text = document.createElement('span')
            text.setAttribute('data-dsa-menu-label', '')
            text.textContent = label
            const check = document.createElement('span')
            check.setAttribute('data-dsa-check', '')
            check.setAttribute('aria-hidden', 'true')
            check.hidden = true
            const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
            svg.setAttribute('viewBox', '0 0 16 16')
            svg.setAttribute('fill', 'none')
            svg.setAttribute('stroke-width', '1.3')
            const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
            path.setAttribute('vector-effect', 'non-scaling-stroke')
            path.setAttribute('d', 'M2.25 8.5L5.49732 11.7473C5.90519 12.1552 6.57263 12.1344 6.95426 11.7018L13.75 4')
            path.setAttribute('stroke', 'currentColor')
            svg.appendChild(path)
            check.appendChild(svg)
            item.appendChild(text)
            item.appendChild(check)
            item.addEventListener('click', (event) => {
              if (event && typeof event.stopPropagation === 'function') event.stopPropagation()
              setSubagentMode(mode)
            })
            menuEl.appendChild(item)
          }
          menuEl.addEventListener('keydown', (event) => {
            if (!event) return
            if (event.key === 'Escape') {
              if (typeof event.preventDefault === 'function') event.preventDefault()
              if (typeof event.stopPropagation === 'function') event.stopPropagation()
              closeMenu(true)
              return
            }
            if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
            if (typeof event.preventDefault === 'function') event.preventDefault()
            const items = [...menuEl.querySelectorAll('[data-dsa-mode]')]
            const index = items.indexOf(document.activeElement)
            const next = event.key === 'ArrowDown'
              ? (index + 1 + items.length) % items.length
              : (index - 1 + items.length) % items.length
            if (items[next]) items[next].focus()
          })
          document.body.appendChild(menuEl)
          return menuEl
        }

        function openMenuAt(x, y, fromKeyboard) {
          ensureMenu()
          updateMenuChecks()
          menuEl.hidden = false
          menuOpen = true
          const rect = menuEl.getBoundingClientRect ? menuEl.getBoundingClientRect() : { width: 0, height: 0 }
          const width = rect.width || 0
          const height = rect.height || 0
          const viewWidth = Number(window.innerWidth) || 0
          const viewHeight = Number(window.innerHeight) || 0
          let left = Number(x) || 0
          let top = Number(y) || 0
          if (viewWidth > 0 && width > 0) left = Math.min(left, viewWidth - width - 8)
          if (viewHeight > 0 && height > 0) top = Math.min(top, viewHeight - height - 8)
          menuEl.style.left = Math.max(8, left) + 'px'
          menuEl.style.top = Math.max(8, top) + 'px'
          if (fromKeyboard === true) {
            const active = menuEl.querySelector('[aria-checked="true"]') || menuEl.querySelector('[data-dsa-mode]')
            try {
              active.focus()
            } catch {
              /* focus stays on the header when the menu cannot take it */
            }
          }
        }

        function closeMenu(returnFocus) {
          if (!menuEl || !menuOpen) return
          menuEl.hidden = true
          menuOpen = false
          if (returnFocus === true && head && head.parentNode) {
            try {
              head.focus()
            } catch {
              /* header may be detached */
            }
          }
        }

        function openSession(id) {
          try {
            if (uiWorkspace && typeof uiWorkspace.openSession === 'function') {
              uiWorkspace.openSession(id)
              return
            }
          } catch {
            /* fall through to the rendered host row */
          }
          try {
            const rows = document.querySelectorAll('[data-row-key]')
            for (let i = 0; i < rows.length; i += 1) {
              if (rows[i].getAttribute('data-row-key') === 'session:' + id) {
                rows[i].click()
                return
              }
            }
          } catch {
            /* no host row available */
          }
        }

        function openRow(id) {
          const row = rowData.get(id)
          if (row && (row.kind === 'done' || row.kind === 'error')) {
            // Keep a just-opened completed row in the group until the user
            // actually leaves this conversation. Opening it clears the host's
            // unread bit, which previously made the row vanish under the
            // cursor. `seen` avoids dropping it during the async navigation
            // tick before the host updates mainReference.sessionId.
            retained = { ...row, seen: false, child: false }
          } else if (row) {
            retained = null
          }
          openSession(id)
        }

        function approvalAction(id, decision) {
          const row = rowData.get(id)
          if (!row || !row.approval || !row.pending || typeof row.pending.answer !== 'function') return
          const token = row.actionKey
          if (!token || busy.has(token)) return
          if (row.pending.answerable === false) return
          busy.set(token, decision)
          approvalErrors.delete(token)
          // Reflect the pending decision immediately; the host's status push
          // (or the rejection below) drives the following render.
          render()
          let result
          try {
            result = row.pending.answer(decision)
          } catch (error) {
            result = Promise.reject(error)
          }
          Promise.resolve(result).then(() => {
            schedule()
          }, (error) => {
            if (busy.get(token) === decision) busy.delete(token)
            const message = error && typeof error.message === 'string' && error.message ? error.message : '操作失败'
            approvalErrors.set(token, message)
            schedule()
          })
        }

        function subagentSummary(row) {
          const parts = []
          if (row.subAttention > 0) parts.push(row.subAttention + ' 个等你处理')
          if (row.subRunning > 0) parts.push(row.subRunning + ' 个运行中')
          if (row.subDone > 0) parts.push(row.subDone + ' 个未读完成')
          return row.subCount + ' 个子代理' + (parts.length ? '：' + parts.join('，') : '')
            + (row.expanded ? '（点击收起）' : '（点击展开）')
        }

        function rowDescription(row, withError) {
          const parts = []
          if (row.sub) parts.push('子代理')
          parts.push(row.title)
          if (row.subCount > 0) parts.push(subagentSummary(row))
          if (row.label) parts.push(row.label)
          if (row.pinned) parts.push('已暂留')
          if (row.archiveBusy) parts.push('归档中')
          if (row.archiveConfirm) {
            const pendingText = Array.isArray(row.archiveConfirm) ? row.archiveConfirm.join('；') : String(row.archiveConfirm)
            parts.push('归档会先停止正在运行的工作' + (pendingText ? '（' + pendingText + '）' : ''))
          }
          if (row.archiveError) parts.push('归档失败：' + row.archiveError)
          if (withError && row.error) parts.push(row.error)
          return parts.join(' · ')
        }

        function rowStateText(row) {
          if (row.archiveBusy) return '归档中…'
          if (row.archiveError) return '归档失败'
          if (row.error) return '失败，重试'
          return row.label
        }

        function applyRowMeta(el, row) {
          el.setAttribute('title', rowDescription(row, true))
          const ariaParts = []
          if (row.sub) ariaParts.push('子代理')
          ariaParts.push(row.title)
          if (row.label) ariaParts.push(row.label)
          if (row.pinned) ariaParts.push('已暂留')
          el.setAttribute('aria-label', ariaParts.join('，'))
          if (row.sub) el.setAttribute('data-dsa-sub', '')
          else el.removeAttribute('data-dsa-sub')
          if (row.child) el.setAttribute('data-dsa-child', '')
          else el.removeAttribute('data-dsa-child')
          if (row.indent) el.setAttribute('data-dsa-indent', '')
          else el.removeAttribute('data-dsa-indent')
          if (row.pinned) el.setAttribute('data-dsa-pinned', 'true')
          else el.removeAttribute('data-dsa-pinned')
          if (row.pinned && row.kind === 'idle') el.setAttribute('data-dsa-pinned-idle', 'true')
          else el.removeAttribute('data-dsa-pinned-idle')
          if (row.approval) el.setAttribute('data-dsa-approval', '')
          else el.removeAttribute('data-dsa-approval')
          if (row.seenNow) el.setAttribute('data-dsa-seen', 'true')
          else el.removeAttribute('data-dsa-seen')
          if (row.busy) el.setAttribute('data-dsa-busy', 'true')
          else el.removeAttribute('data-dsa-busy')
          if (row.error) el.setAttribute('data-dsa-failed', 'true')
          else el.removeAttribute('data-dsa-failed')
          if (row.archiveBusy) el.setAttribute('data-dsa-archiving', 'true')
          else el.removeAttribute('data-dsa-archiving')
          if (row.archiveError) el.setAttribute('data-dsa-archive-failed', 'true')
          else el.removeAttribute('data-dsa-archive-failed')
          if (row.archiveConfirm) el.setAttribute('data-dsa-archive-confirm', 'true')
          else el.removeAttribute('data-dsa-archive-confirm')
          const title = el.querySelector('[data-dsa-title]')
          if (title) {
            const titleText = row.title
            if (title.textContent !== titleText) title.textContent = titleText
          }
          const state = el.querySelector('[data-dsa-state]')
          if (state) {
            const stateText = rowStateText(row)
            if (state.textContent !== stateText) state.textContent = stateText
            if (state.getAttribute('data-dsa-state') !== row.kind) state.setAttribute('data-dsa-state', row.kind)
          }
          const subs = el.querySelector('[data-dsa-subs]')
          if (subs) {
            const count = row.subCount || 0
            if (count > 0) {
              subs.removeAttribute('hidden')
              subs.textContent = (row.expanded ? '−' : '+') + count
              subs.setAttribute('aria-expanded', row.expanded ? 'true' : 'false')
              subs.setAttribute('aria-label', (row.expanded ? '收起 ' : '展开 ') + count + ' 个子代理')
              subs.setAttribute('title', subagentSummary(row))
            } else {
              subs.setAttribute('hidden', '')
              subs.setAttribute('aria-expanded', 'false')
              subs.textContent = ''
            }
          }
          const allow = el.querySelector('[data-dsa-act="allow"]')
          const reject = el.querySelector('[data-dsa-act="reject"]')
          if (allow) {
            allow.disabled = row.busy === true
            allow.textContent = row.busy ? (row.busyDecision === 'allowed-once' ? '处理中…' : '批准') : '批准'
          }
          if (reject) {
            reject.disabled = row.busy === true
            reject.textContent = row.busy ? (row.busyDecision === 'rejected' ? '处理中…' : '拒绝') : '拒绝'
          }
          const pin = el.querySelector('[data-dsa-pin]')
          if (pin) {
            pin.setAttribute('aria-pressed', row.pinned ? 'true' : 'false')
            pin.setAttribute('aria-label', (row.pinned ? '取消暂留 ' : '暂留到进行中 ') + row.title)
            pin.setAttribute('title', row.pinned ? '取消暂留' : '暂留到进行中')
            const pinHead = pin.querySelector('[data-dsa-pin-head]')
            if (pinHead) pinHead.setAttribute('fill', row.pinned ? 'currentColor' : 'none')
          }
          const archive = el.querySelector('[data-dsa-archive]')
          if (archive) {
            archive.disabled = Boolean(row.archiveBusy)
            archive.setAttribute('aria-busy', row.archiveBusy ? 'true' : 'false')
            archive.setAttribute('aria-haspopup', 'dialog')
            archive.setAttribute('aria-expanded', row.archiveConfirm ? 'true' : 'false')
            archive.setAttribute('aria-label', (row.archiveBusy ? '正在归档 ' : '归档 ') + row.title)
            archive.setAttribute('title', row.archiveBusy ? '归档中…' : '归档会话')
          }
          const more = el.querySelector('[data-dsa-more]')
          if (more) {
            more.disabled = Boolean(row.archiveBusy)
            more.setAttribute('aria-expanded', rowMenuId === row.id ? 'true' : 'false')
            more.setAttribute('aria-label', '更多操作 ' + row.title)
            more.setAttribute('title', '更多操作')
          }
        }

        function createPinIcon() {
          const svgNs = 'http://www.w3.org/2000/svg'
          const svg = document.createElementNS(svgNs, 'svg')
          svg.setAttribute('viewBox', '0 0 16 16')
          svg.setAttribute('fill', 'none')
          svg.setAttribute('stroke-width', '1.3')
          svg.setAttribute('aria-hidden', 'true')
          svg.setAttribute('focusable', 'false')
          const head = document.createElementNS(svgNs, 'path')
          head.setAttribute('data-dsa-pin-head', '')
          head.setAttribute('vector-effect', 'non-scaling-stroke')
          head.setAttribute('d', 'M9.96976 1.70572L13.1554 3.93629L10.9019 8.12317L11.5158 11.605L10.7192 12.7427L2.52767 7.00693L3.3243 5.86922L6.80612 5.25528L9.96976 1.70572Z')
          head.setAttribute('stroke', 'currentColor')
          head.setAttribute('stroke-linejoin', 'round')
          head.setAttribute('fill', 'none')
          const needle = document.createElementNS(svgNs, 'path')
          needle.setAttribute('d', 'M6.05285 9.47511C6.27284 9.16094 6.70586 9.08458 7.02003 9.30457C7.3342 9.52455 7.41055 9.95757 7.19057 10.2717L3.98587 14.4708L3.21223 13.9291L6.05285 9.47511Z')
          needle.setAttribute('fill', 'currentColor')
          svg.appendChild(head)
          svg.appendChild(needle)
          return svg
        }

        function createArchiveIcon() {
          const svgNs = 'http://www.w3.org/2000/svg'
          const svg = document.createElementNS(svgNs, 'svg')
          svg.setAttribute('viewBox', '0 0 16 16')
          svg.setAttribute('fill', 'none')
          svg.setAttribute('stroke', 'currentColor')
          svg.setAttribute('stroke-width', '1.3')
          svg.setAttribute('stroke-linecap', 'round')
          svg.setAttribute('stroke-linejoin', 'round')
          svg.setAttribute('aria-hidden', 'true')
          svg.setAttribute('focusable', 'false')
          for (const d of [
            'M13.5 2.5H2.5C1.94772 2.5 1.5 2.94772 1.5 3.5V4.5C1.5 5.05228 1.94772 5.5 2.5 5.5H13.5C14.0523 5.5 14.5 5.05228 14.5 4.5V3.5C14.5 2.94772 14.0523 2.5 13.5 2.5Z',
            'M2.5 5.5V13.5C2.5 13.7652 2.60536 14.0196 2.79289 14.2071C2.98043 14.3946 3.23478 14.5 3.5 14.5H12.5C12.7652 14.5 13.0196 14.3946 13.2071 14.2071C13.3946 14.0196 13.5 13.7652 13.5 13.5V5.5',
            'M6.5 9.5H9.5',
          ]) {
            const path = document.createElementNS(svgNs, 'path')
            path.setAttribute('vector-effect', 'non-scaling-stroke')
            path.setAttribute('d', d)
            svg.appendChild(path)
          }
          return svg
        }

        function createMoreIcon() {
          const svgNs = 'http://www.w3.org/2000/svg'
          const svg = document.createElementNS(svgNs, 'svg')
          svg.setAttribute('viewBox', '0 0 16 16')
          svg.setAttribute('fill', 'currentColor')
          svg.setAttribute('aria-hidden', 'true')
          svg.setAttribute('focusable', 'false')
          for (const cx of [3.2, 8, 12.8]) {
            const dot = document.createElementNS(svgNs, 'circle')
            dot.setAttribute('cx', String(cx))
            dot.setAttribute('cy', '8')
            dot.setAttribute('r', '1.25')
            svg.appendChild(dot)
          }
          return svg
        }

        function createRow(row, selected) {
          const el = document.createElement('div')
          el.setAttribute('data-dsa-row', '')
          el.setAttribute('data-session-id', row.id)
          el.setAttribute('role', 'treeitem')
          el.setAttribute('tabindex', '0')
          if (selected) el.setAttribute('aria-selected', 'true')
          const dot = document.createElement('span')
          dot.setAttribute('data-dsa-dot', row.kind)
          dot.setAttribute('aria-hidden', 'true')
          const title = document.createElement('span')
          title.setAttribute('data-dsa-title', '')
          const state = document.createElement('span')
          state.setAttribute('data-dsa-state', row.kind)
          const subs = document.createElement('button')
          subs.type = 'button'
          subs.setAttribute('data-dsa-subs', '')
          subs.setAttribute('aria-expanded', 'false')
          subs.hidden = true
          subs.addEventListener('click', (event) => {
            if (event && typeof event.stopPropagation === 'function') event.stopPropagation()
            if (event && typeof event.preventDefault === 'function') event.preventDefault()
            toggleExpanded(row.id)
          })
          const actions = document.createElement('span')
          actions.setAttribute('data-dsa-actions', '')
          const allow = document.createElement('button')
          allow.type = 'button'
          allow.setAttribute('data-dsa-act', 'allow')
          allow.setAttribute('title', '批准这次操作')
          const reject = document.createElement('button')
          reject.type = 'button'
          reject.setAttribute('data-dsa-act', 'reject')
          reject.setAttribute('title', '拒绝这次操作')
          allow.addEventListener('click', (event) => {
            if (event && typeof event.stopPropagation === 'function') event.stopPropagation()
            if (event && typeof event.preventDefault === 'function') event.preventDefault()
            approvalAction(row.id, 'allowed-once')
          })
          reject.addEventListener('click', (event) => {
            if (event && typeof event.stopPropagation === 'function') event.stopPropagation()
            if (event && typeof event.preventDefault === 'function') event.preventDefault()
            approvalAction(row.id, 'rejected')
          })
          actions.appendChild(allow)
          actions.appendChild(reject)
          const pin = document.createElement('button')
          pin.type = 'button'
          pin.setAttribute('data-dsa-pin', '')
          pin.setAttribute('aria-pressed', 'false')
          pin.setAttribute('aria-label', '暂留到进行中')
          pin.setAttribute('title', '暂留到进行中')
          pin.appendChild(createPinIcon())
          pin.addEventListener('click', (event) => {
            if (event && typeof event.stopPropagation === 'function') event.stopPropagation()
            if (event && typeof event.preventDefault === 'function') event.preventDefault()
            togglePin(row.id)
          })
          const archive = document.createElement('button')
          archive.type = 'button'
          archive.setAttribute('data-dsa-archive', '')
          archive.setAttribute('aria-label', '归档会话')
          archive.setAttribute('aria-busy', 'false')
          archive.setAttribute('title', '归档会话')
          archive.appendChild(createArchiveIcon())
          archive.addEventListener('click', (event) => {
            if (event && typeof event.stopPropagation === 'function') event.stopPropagation()
            if (event && typeof event.preventDefault === 'function') event.preventDefault()
            if (confirmId === row.id) {
              const cancel = confirmEl && confirmEl.querySelector('[data-dsa-archive-cancel]')
              if (cancel && typeof cancel.focus === 'function') cancel.focus()
              return
            }
            runArchive(row.id, false)
          })
          const more = document.createElement('button')
          more.type = 'button'
          more.setAttribute('data-dsa-more', '')
          more.setAttribute('aria-haspopup', 'menu')
          more.setAttribute('aria-expanded', 'false')
          more.setAttribute('aria-label', '更多操作')
          more.setAttribute('title', '更多操作')
          more.appendChild(createMoreIcon())
          more.addEventListener('click', (event) => {
            if (event && typeof event.stopPropagation === 'function') event.stopPropagation()
            if (event && typeof event.preventDefault === 'function') event.preventDefault()
            if (rowMenuId === row.id) closeRowMenu(true)
            else openRowMenu(row.id, more)
          })
          el.appendChild(dot)
          el.appendChild(title)
          el.appendChild(state)
          el.appendChild(subs)
          el.appendChild(actions)
          el.appendChild(pin)
          el.appendChild(archive)
          el.appendChild(more)
          applyRowMeta(el, row)
          el.addEventListener('click', (event) => {
            if (event && typeof event.stopPropagation === 'function') event.stopPropagation()
            openRow(row.id)
          })
          el.addEventListener('keydown', (event) => {
            if (!event || event.target !== el) return
            if (event.key !== 'Enter' && event.key !== ' ') return
            if (typeof event.preventDefault === 'function') event.preventDefault()
            if (typeof event.stopPropagation === 'function') event.stopPropagation()
            openRow(row.id)
          })
          return el
        }

        function updateRow(el, row, selected) {
          applyRowMeta(el, row)
          const dot = el.querySelector('[data-dsa-dot]')
          if (dot && dot.getAttribute('data-dsa-dot') !== row.kind) dot.setAttribute('data-dsa-dot', row.kind)
          const title = el.querySelector('[data-dsa-title]')
          if (title) {
            const titleText = row.title
            if (title.textContent !== titleText) title.textContent = titleText
          }
          const state = el.querySelector('[data-dsa-state]')
          if (state) {
            const stateText = rowStateText(row)
            if (state.getAttribute('data-dsa-state') !== row.kind) state.setAttribute('data-dsa-state', row.kind)
            if (state.textContent !== stateText) state.textContent = stateText
          }
          if (selected) el.setAttribute('aria-selected', 'true')
          else el.removeAttribute('aria-selected')
        }

        function findAnchor() {
          const providers = Array.isArray(window.__dshSidebarActiveAnchorProviders)
            ? window.__dshSidebarActiveAnchorProviders
            : []
          for (let i = providers.length - 1; i >= 0; i -= 1) {
            try {
              const candidate = providers[i]()
              if (candidate && candidate.parentNode) return candidate
            } catch {
              /* a provider that cannot answer falls back to the shipped slot */
            }
          }
          const workspaces = document.querySelector('[data-slot="sidebar.workspaces"]')
          if (workspaces && workspaces.parentNode) return workspaces
          return null
        }

        function currentSessionId() {
          try {
            const current = uiWorkspace && uiWorkspace.mainReference && uiWorkspace.mainReference.sessionId
            if (typeof current === 'string') return current
          } catch {
            /* main view not ready */
          }
          return null
        }

        function render() {
          if (disposed) return
          const anchor = findAnchor()
          if (!anchor) {
            if (group && group.parentNode) group.parentNode.removeChild(group)
            if (confirmEl) confirmEl.hidden = true
            closeRowMenu(false)
            renderedRows = []
            return
          }
          ensureGroup(anchor)
          const selected = currentSessionId()
          const rows = buildRows(uiWorkspace, statusStore, subagentMode, expandedParents, selected, pinned)
          // A kept row is released only after it has actually been the main
          // view's session and the user has moved on to a different one.
          if (retained !== null) {
            if (selected === retained.id) retained.seen = true
            else if (retained.seen) retained = null
          }
          // A completed session that finishes while the user is already
          // reading it is kept too: the host clears its unread bit once the
          // visible view acknowledges it, but the row should stay until the
          // user leaves this conversation.
          if (retained === null && typeof selected === 'string') {
            const current = rows.find((row) => row.id === selected)
            if (current && (current.kind === 'done' || current.kind === 'error')) {
              retained = { ...current, seen: true }
            }
          }
          if (retained !== null) {
            const existing = rows.find((row) => row.id === retained.id)
            const archivedSnap = snapshotOf(uiWorkspace && uiWorkspace.workspaces && uiWorkspace.workspaces.list)
            const archivedNow = new Set(Array.isArray(archivedSnap && archivedSnap.archivedSessionIds)
              ? archivedSnap.archivedSessionIds
              : [])
            if (archivedNow.has(retained.id)) {
              retained = null
            } else if (existing) {
              if (existing.kind === 'running' || existing.kind === 'attention') retained = null
              else retained = { ...existing, seen: retained.seen }
            } else {
              rows.push({
                ...retained, child: false, subCount: 0, subRunning: 0, subAttention: 0, subDone: 0,
                indent: false, pinned: pinned.has(retained.id), children: [], expanded: false,
              })
              rows.sort(comparePinnedRows)
            }
          }
          const activeTokens = new Set(rows.filter((row) => row.approval && row.actionKey).map((row) => row.actionKey))
          for (const token of [...busy.keys()]) {
            if (!activeTokens.has(token)) busy.delete(token)
          }
          for (const token of [...approvalErrors.keys()]) {
            if (!activeTokens.has(token)) approvalErrors.delete(token)
          }
          const archiveIds = new Set(rows.map((row) => row.id))
          for (const id of [...archiveConfirm.keys()]) {
            if (!archiveIds.has(id)) {
              archiveConfirm.delete(id)
              if (confirmId === id) confirmId = null
            }
          }
          for (const id of [...archiveErrors.keys()]) {
            if (!archiveIds.has(id)) archiveErrors.delete(id)
          }
          for (const row of rows) {
            const decision = row.approval && row.actionKey ? busy.get(row.actionKey) : undefined
            row.busy = Boolean(decision)
            row.busyDecision = decision || null
            row.error = row.approval && row.actionKey ? (approvalErrors.get(row.actionKey) || null) : null
            row.archiveBusy = archiveBusy.has(row.id)
            row.archiveConfirm = archiveConfirm.get(row.id) || null
            row.archiveError = archiveErrors.get(row.id) || null
            row.seenNow = row.id === selected && (row.kind === 'done' || row.kind === 'error')
          }
          renderedRows = rows
          if (rows.length === 0) {
            busy.clear()
            approvalErrors.clear()
            archiveBusy.clear()
            archiveConfirm.clear()
            archiveErrors.clear()
            confirmId = null
            focusConfirmOnRender = false
            if (confirmEl) confirmEl.hidden = true
            closeRowMenu(false)
            for (const el of rowNodes.values()) el.remove()
            rowNodes.clear()
            rowData.clear()
            group.setAttribute('hidden', '')
            group.removeAttribute('data-dsa-running')
            group.removeAttribute('data-dsa-kind')
            return
          }
          group.removeAttribute('hidden')
          const colored = rows.filter((row) => !row.seenNow)
          const dominant = colored.some((row) => row.kind === 'running')
            ? 'running'
            : colored.some((row) => row.kind === 'attention')
              ? 'attention'
              : colored.some((row) => row.kind === 'error')
                ? 'error'
                : colored.some((row) => row.kind === 'done') ? 'done' : 'idle'
          group.setAttribute('data-dsa-kind', dominant)
          if (dominant === 'running') group.setAttribute('data-dsa-running', 'true')
          else group.removeAttribute('data-dsa-running')
          countEl.textContent = String(rows.filter((row) => !row.child).length)
          head.setAttribute('aria-expanded', collapsed ? 'false' : 'true')
          head.setAttribute('aria-label', collapsed ? '展开进行中' : '收起进行中')
          head.setAttribute('title', 'AI 正在处理、等你回应或刚完成还没看的会话 · 悬停行可暂留或归档 · Alt+J / Alt+K 切换 · 右键设置子代理显示')
          chevronEl.setAttribute('data-dsa-chevron-collapsed', collapsed ? 'true' : 'false')
          if (collapsed) listEl.setAttribute('hidden', '')
          else listEl.removeAttribute('hidden')

          // Reconcile keyed row nodes in place: never detach a running row just
          // because its title/updatedAt changed, otherwise its CSS pulse restarts.
          rowData.clear()
          for (const row of rows) rowData.set(row.id, row)
          const wanted = new Set(rows.map((row) => row.id))
          for (const [id, el] of rowNodes) {
            if (!wanted.has(id)) {
              el.remove()
              rowNodes.delete(id)
            }
          }
          let cursor = listEl.firstChild
          for (const row of rows) {
            let el = rowNodes.get(row.id)
            if (!el) {
              el = createRow(row, row.id === selected)
              rowNodes.set(row.id, el)
            } else {
              updateRow(el, row, row.id === selected)
            }
            if (el !== cursor) listEl.insertBefore(el, cursor)
            else cursor = cursor.nextSibling
          }
          renderArchiveConfirm(rows)
          if (rowMenuId !== null && !rows.some((row) => row.id === rowMenuId)) closeRowMenu(false)
          if (restoreArchiveFocusId !== null) {
            const focusId = restoreArchiveFocusId
            restoreArchiveFocusId = null
            const targetRow = rowNodes.get(focusId)
            const target = targetRow && targetRow.querySelector('[data-dsa-archive]')
            if (target && typeof target.focus === 'function') {
              try {
                target.focus()
              } catch {
                /* the row may be mid-removal */
              }
            }
          }
        }

        function schedule() {
          if (disposed || rafId) return
          const run = () => {
            rafId = 0
            if (!disposed) render()
          }
          if (typeof window.requestAnimationFrame === 'function') rafId = window.requestAnimationFrame(run)
          else rafId = window.setTimeout(run, 16)
        }

        function subscribe(store) {
          try {
            if (store && typeof store.subscribe === 'function') {
              const off = store.subscribe(schedule)
              if (typeof off === 'function') cleanups.push(off)
            }
          } catch {
            /* refresh timer still runs */
          }
        }

        subscribe(uiWorkspace && uiWorkspace.sessions && uiWorkspace.sessions.list)
        subscribe(uiWorkspace && uiWorkspace.workspaces && uiWorkspace.workspaces.list)
        subscribe(statusStore)

        const onKeyDown = (event) => {
          const direction = cycleDirection(event)
          if (!direction) return
          const target = nextRowId(renderedRows, currentSessionId(), direction)
          if (!target) return
          if (typeof event.preventDefault === 'function') event.preventDefault()
          if (typeof event.stopPropagation === 'function') event.stopPropagation()
          openRow(target)
        }
        window.addEventListener('keydown', onKeyDown, true)
        cleanups.push(() => window.removeEventListener('keydown', onKeyDown, true))

        const onDocMouseDown = (event) => {
          const target = event && event.target
          if (menuOpen && !(menuEl && target && typeof menuEl.contains === 'function' && menuEl.contains(target))) {
            closeMenu(false)
          }
          if (confirmId !== null && confirmEl && !confirmEl.hidden && target
            && typeof confirmEl.contains === 'function' && !confirmEl.contains(target)) {
            cancelArchive(confirmId)
          }
          if (rowMenuId !== null && rowMenuEl && !rowMenuEl.hidden && target
            && typeof rowMenuEl.contains === 'function' && !rowMenuEl.contains(target)) {
            const more = typeof target.closest === 'function' ? target.closest('[data-dsa-more]') : null
            if (!more) closeRowMenu(false)
          }
        }
        const onDocKeyDown = (event) => {
          if (!event) return
          if (event.key === 'Escape') {
            if (menuOpen) {
              if (typeof event.preventDefault === 'function') event.preventDefault()
              if (typeof event.stopPropagation === 'function') event.stopPropagation()
              closeMenu(true)
            } else if (confirmId !== null) {
              if (typeof event.preventDefault === 'function') event.preventDefault()
              if (typeof event.stopPropagation === 'function') event.stopPropagation()
              cancelArchive(confirmId)
            } else if (rowMenuId !== null) {
              if (typeof event.preventDefault === 'function') event.preventDefault()
              if (typeof event.stopPropagation === 'function') event.stopPropagation()
              closeRowMenu(true)
            }
            return
          }
          if (rowMenuId !== null && rowMenuEl && !rowMenuEl.hidden
            && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
            const items = [...rowMenuEl.querySelectorAll('[data-dsa-row-menu-item]:not(:disabled)')]
            if (items.length === 0) return
            if (typeof event.preventDefault === 'function') event.preventDefault()
            if (typeof event.stopPropagation === 'function') event.stopPropagation()
            const index = items.indexOf(document.activeElement)
            const step = event.key === 'ArrowDown' ? 1 : -1
            const next = index === -1
              ? (step === 1 ? 0 : items.length - 1)
              : (index + step + items.length) % items.length
            try {
              items[next].focus()
            } catch {
              /* focus may be unavailable */
            }
          }
        }
        const onWindowDismiss = () => {
          if (menuOpen) closeMenu(false)
          if (confirmId !== null) cancelArchive(confirmId)
          if (rowMenuId !== null) closeRowMenu(false)
        }
        const onVisibilityChange = () => {
          if (!disposed && !document.hidden) render()
        }
        document.addEventListener('mousedown', onDocMouseDown, true)
        document.addEventListener('keydown', onDocKeyDown, true)
        document.addEventListener('scroll', onWindowDismiss, true)
        document.addEventListener('visibilitychange', onVisibilityChange)
        window.addEventListener('blur', onWindowDismiss)
        window.addEventListener('resize', onWindowDismiss)
        cleanups.push(() => document.removeEventListener('mousedown', onDocMouseDown, true))
        cleanups.push(() => document.removeEventListener('keydown', onDocKeyDown, true))
        cleanups.push(() => document.removeEventListener('scroll', onWindowDismiss, true))
        cleanups.push(() => window.removeEventListener('blur', onWindowDismiss))
        cleanups.push(() => window.removeEventListener('resize', onWindowDismiss))
        cleanups.push(() => document.removeEventListener('visibilitychange', onVisibilityChange))

        const instance = {
          dispose() {
            if (disposed) return
            disposed = true
            renderedRows = []
            if (orderObserver) {
              try {
                orderObserver.disconnect()
              } catch {
                /* already detached */
              }
              orderObserver = null
            }
            observedParent = null
            if (timerId) {
            window.clearTimeout(timerId)
            timerId = 0
          }
          if (toastTimerId) {
            window.clearTimeout(toastTimerId)
            toastTimerId = 0
          }
          toast = null
            if (rafId) {
              if (typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(rafId)
              else window.clearTimeout(rafId)
              rafId = 0
            }
            for (const cleanup of cleanups.splice(0)) {
              try {
                cleanup()
              } catch {
                /* continue cleanup */
              }
            }
            if (group && group.parentNode) group.parentNode.removeChild(group)
            group = null
          if (menuEl && menuEl.parentNode) menuEl.parentNode.removeChild(menuEl)
          menuEl = null
          menuOpen = false
          if (confirmEl && confirmEl.parentNode) confirmEl.parentNode.removeChild(confirmEl)
          confirmEl = null
          confirmId = null
          if (rowMenuEl && rowMenuEl.parentNode) rowMenuEl.parentNode.removeChild(rowMenuEl)
          rowMenuEl = null
          rowMenuId = null
          rowMenuTrigger = null
          if (toastEl && toastEl.parentNode) toastEl.parentNode.removeChild(toastEl)
          toastEl = null
          if (liveEl && liveEl.parentNode) liveEl.parentNode.removeChild(liveEl)
          liveEl = null
            if (window[INSTANCE_KEY] === instance) {
              try {
                delete window[INSTANCE_KEY]
              } catch {
                window[INSTANCE_KEY] = null
              }
            }
          },
        }
        window[INSTANCE_KEY] = instance
        render()
        const armRefresh = () => {
          if (disposed) return
          timerId = window.setTimeout(() => {
            timerId = 0
            if (disposed) return
            if (!document.hidden) render()
            armRefresh()
          }, REFRESH_MS)
        }
        armRefresh()
        return () => instance.dispose()
      }, 'dsh-sidebar-active: active group, approval actions and cycling shortcuts')
    }

    return {
      inject: ['uiWorkspace', 'uiSession', 'uiSession.sessionStatus'],
      apply,
      __test: { collectRows, buildRows, approvalOf, pendingLabel, cycleDirection, nextRowId },
    }
  },
})

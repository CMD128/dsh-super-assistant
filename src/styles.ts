// Keep the workbench inside its host panel. The settings dialog owns its own scroll.
export const css = `
.gw-panel-detail {overflow-wrap:anywhere; font-size:13px; line-height:1.55; padding:4px 6px 6px; color:var(--dsw-alias-label-secondary,#626774)}
.gw-panel-detail strong {color:var(--dsw-alias-label-primary,#1b1f2a)}
.gw-panel-detail p {margin:5px 0}
.gw-panel-detail button {font:inherit; background:none; border:0; padding:4px 0; color:var(--dsw-alias-link,#365ec9); cursor:pointer}
.gw-assist .gw-schedules .gw-plan {padding:10px 0; border-top:1px solid var(--gw-line); flex-wrap:wrap; gap:6px 16px}
.gw-assist .gw-plan small {display:block; color:var(--gw-muted); margin:2px 0 0}
.gw-assist .gw-plan span:last-child {font-variant-numeric:tabular-nums; font-size:13px}

.gw-assist {
  --gw-muted:var(--dsw-alias-label-secondary,#626774);
  --gw-line:var(--dsw-alias-border-l2,#dedfe5);
  --gw-card:var(--dsw-alias-bg-layer-1,#fff);
  --gw-accent:var(--dsw-alias-link,#365ec9);
  --gw-error:var(--dsw-alias-state-error-primary,#b7352d);
  --gw-ok:var(--dsw-alias-state-success-primary,#148252);
  width:100%; height:100%; min-width:0; overflow:auto; container-type:inline-size;
  background:var(--dsw-alias-bg-base,#fafbfc); color:var(--dsw-alias-label-primary,#1b1f2a);
  font-size:14px; line-height:1.55; text-align:start; overflow-wrap:anywhere
}
.gw-assist.gw-embedded { height:auto; overflow:visible; background:none }
.gw-assist, .gw-assist *:where(:not(.gw-compose *)) { box-sizing:border-box; min-width:0 }
.gw-assist.gw-source {display:flex; flex-wrap:wrap; align-items:center; gap:0 12px; color:var(--gw-muted); margin:4px 0 12px}
.gw-assist.gw-source button.gw-link {min-height:28px; color:inherit; font-size:13px; text-align:start; white-space:normal}
.gw-assist.gw-source button.gw-link:hover {color:var(--gw-accent)}
.gw-assist.gw-result { display:grid; gap:4px; margin:12px 0; padding:2px 0 2px 14px; border-inline-start:3px solid var(--gw-line); white-space:pre-wrap; font-size:15px }
.gw-assist.gw-result .gw-row { font-size:13px; color:var(--gw-muted) }
.gw-assist.gw-result .gw-row button { flex-shrink:0; min-height:26px; font-size:13px }
.gw-assist.gw-result .gw-row { flex-wrap:wrap; gap:4px 12px }
.gw-assist.gw-result .gw-row .gw-result-label { color:inherit; flex-shrink:1; text-align:start; white-space:normal }
.gw-assist.gw-result .gw-actions { margin:0; gap:12px }
.gw-assist.gw-result summary,.gw-assist.gw-result .gw-origin { cursor:pointer; justify-self:start; font-size:13px; color:var(--gw-accent) }
.gw-assist.gw-receipt { padding-inline:var(--dsh-composer-side-clearance) }
.gw-assist .gw-strip {display:flex; gap:10px; align-items:center; max-width:var(--dsh-composer-card-max-width); margin:0 auto; padding:6px 12px; border-radius:12px; border:1px solid var(--gw-line);background:var(--gw-card)}
.gw-assist .gw-strip button:first-child {color:inherit;flex:1;text-align:left}
.gw-assist .gw-strip :is(button:first-child,small) {display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px}
.gw-strip b {color:var(--gw-accent)}
.gw-assist .gw-controls .gw-row {justify-content:flex-start;gap:8px;flex-wrap:wrap}
.gw-assist .gw-controls button {font-size:13px;min-height:32px;padding:4px 9px}
.gw-assist .gw-page { max-width:860px; margin:0 auto; padding:28px clamp(14px,4cqw,38px) 56px }
.gw-embedded .gw-page { padding:2px 2px 20px }
.gw-assist :is(h2,h3,h4,p,fieldset):where(:not(.gw-compose *)) { padding:0; margin:0; border:0; font:inherit }
.gw-assist h2:where(:not(.gw-compose *)) { font-size:21px; font-weight:600 }
.gw-assist h3:where(:not(.gw-compose *)) { font-size:15px; font-weight:600 }
.gw-assist h4:where(:not(.gw-compose *)) { font-size:15px; font-weight:550 }
.gw-assist :is(p,small,time):where(:not(.gw-compose *)) { color:var(--gw-muted); font-size:13px }
.gw-assist p:where(:not(.gw-compose *)) { margin:6px 0 }
.gw-assist button:where(:not(.gw-compose *)), .gw-assist select:where(:not(.gw-compose *)), .gw-assist input:where(:not(.gw-compose *)):not([type=checkbox]) {
  min-height:38px; border:1px solid var(--gw-line); border-radius:9px; font:inherit;
  background:var(--gw-card); color:inherit; padding:7px 11px; max-width:100%
}
.gw-assist button:where(:not(.gw-compose *)) {
  display:inline-flex; align-items:center; justify-content:center; gap:6px;
  cursor:pointer; font-size:13px; font-weight:500; line-height:1.35;
  transition:background .1s; touch-action:manipulation
}
.gw-assist :is(button,input,select):where(:not(.gw-compose *)):focus-visible { outline:2px solid var(--gw-accent); outline-offset:2px }
.gw-assist button:where(:not(.gw-compose *)):disabled { opacity:.5; cursor:default }
.gw-assist button:where(:not(.gw-compose *)).gw-primary, .gw-assist button:where(:not(.gw-compose *)).gw-delete {
  border:0; background:var(--dsw-alias-label-primary,#1e293b);
  color:var(--dsw-alias-bg-base,#fff); padding:9px 15px
}
.gw-assist button:where(:not(.gw-compose *)).gw-delete { background:#ac342f; color:white }
.gw-assist button:where(:not(.gw-compose *)).gw-link { padding:0 2px; background:none; color:var(--gw-accent); border:0 }
.gw-assist .gw-nav { border-bottom:1px solid var(--gw-line); margin-top:12px }
.gw-assist .gw-nav button { color:var(--gw-muted); border:0; background:none; border-radius:0; min-height:44px }
.gw-assist .gw-nav .gw-selected { color:inherit; box-shadow:0 2px 0 currentColor }
.gw-assist .gw-nav .gw-refresh { margin-inline-start:auto; padding-inline-end:2px }
.gw-embedded .gw-nav { border-bottom:0; margin-top:0 }
.gw-embedded .gw-nav:empty { display:none }
.gw-assist button:where(:not(.gw-compose *)):enabled:hover { text-decoration:underline; text-underline-offset:4px }
.gw-assist .gw-alert, .gw-assist [role=status]:not(:empty) {
  margin:12px 0; padding:10px 12px; border-radius:9px;
  background:color-mix(in srgb,currentColor 6%,transparent); font-size:13px
}
.gw-assist :is(.gw-alert, button.gw-danger) { color:var(--gw-error) }
.gw-assist .gw-row, .gw-assist .gw-actions { display:flex; align-items:center; justify-content:space-between; gap:12px }
.gw-assist .gw-actions { justify-content:flex-end; margin-top:16px; gap:8px }
.gw-assist .gw-row.gw-nav { justify-content:flex-start; gap:4px }
.gw-assist .gw-block, .gw-assist section:where(:not(.gw-compose *)) { margin-top:24px }
.gw-assist h3:where(:not(.gw-compose *)) small { padding-left:8px; font-variant-numeric:tabular-nums }
.gw-assist article:where(:not(.gw-compose *)), .gw-assist .gw-source, .gw-assist .gw-blank {
  padding:16px 18px; margin-top:12px; background:var(--gw-card);
  border:1px solid var(--gw-line); border-radius:13px
}
.gw-assist .gw-draft { border-color:color-mix(in srgb,var(--gw-accent) 42%,var(--gw-line)) }
.gw-assist .gw-draft>h4 { color:var(--gw-accent) }
.gw-assist summary:where(:not(.gw-compose *)) { cursor:pointer }
.gw-assist .gw-body {
  font-size:14px; white-space:pre-wrap; padding:12px 0; margin:8px 0;
  border-block:1px solid var(--gw-line)
}
.gw-assist .gw-task .gw-body { overflow:auto; max-height:20em }
.gw-assist .gw-blank { text-align:center; padding:38px 20px }
.gw-assist .gw-blank svg { color:var(--gw-muted); margin:0 auto 14px }
.gw-assist .gw-badge {
  font-size:12px; border-radius:50px; color:var(--gw-muted); padding:3px 9px;
  flex:none; background:color-mix(in srgb,currentColor 9%,transparent)
}
.gw-assist :is([data-status=running],[data-status=delivered]) { color:var(--gw-accent) }
.gw-assist [data-status=completed] { color:var(--gw-ok) }
.gw-assist [data-status=failed] { color:var(--gw-error) }
.gw-assist :is([data-status=blocked],[data-status=review]) { color:var(--dsw-alias-state-warn-label,#a35704) }
.gw-assist .gw-block>select { width:100%; margin-top:10px }
.gw-assist .gw-source { display:grid; grid-template-columns:1fr 2fr; gap:8px }
.gw-assist .gw-source .gw-row:last-child { grid-column:1 / -1 }
.gw-assist .gw-source .gw-row input:not([type=checkbox]) { flex:1; width:100% }
.gw-assist .gw-source .gw-row { gap:6px; flex-wrap:wrap }
.gw-assist .gw-save .gw-actions { margin:0; justify-content:flex-start }
.gw-assist .gw-save { margin-top:16px; position:sticky; bottom:0; z-index:1; border-top:1px solid var(--gw-line);
 padding:10px 0 max(10px, env(safe-area-inset-bottom)); background:var(--dsw-alias-bg-base,#fafbfc) }
.gw-assist form :is(input,select) { scroll-margin-bottom:82px }
.gw-assist .gw-source label { display:flex; align-items:center; gap:8px; font-size:13px; cursor:pointer; min-height:38px }
.gw-assist input:where(:not(.gw-compose *))[type=checkbox] { appearance:auto; accent-color:var(--gw-accent); width:16px; height:16px; margin:0 }
.gw-assist .gw-project-config label { display:flex; gap:8px; align-items:center; min-height:38px }
.gw-assist .gw-patrol-grid {display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,165px),1fr));gap:10px 14px}
.gw-assist .gw-patrol .gw-row {flex-wrap:wrap;gap:6px 12px}
.gw-assist .gw-patrol article {overflow-wrap:anywhere}
.gw-assist .gw-patrol details {margin:6px 0 10px;font-size:13px}
.gw-assist .gw-patrol summary {color:var(--gw-accent);width:fit-content}
.gw-assist .gw-patrol details p {white-space:pre-wrap}
.gw-assist .gw-patrol small {color:var(--gw-muted)}
.gw-assist .gw-patrol article p {color:inherit;margin:6px 0}
.gw-assist .gw-patrol .gw-actions {gap:10px;flex-wrap:wrap}
.gw-assist .gw-project-fields details label {display:flex;gap:8px;margin:8px 0}
.gw-assist .gw-project-fields { display:grid; gap:8px; padding-top:8px }
.gw-assist .gw-project-fields label:has(:not([type=checkbox]):is(input,select)) { display:grid; gap:4px }
.gw-assist .gw-project-fields :is(input:not([type=checkbox]),select) { width:100% }
.gw-assist .gw-grant { padding:12px 0; border-bottom:1px solid var(--gw-line) }
.gw-assist .gw-grant small { display:block; font-size:11px; margin-top:3px }
.gw-assist .gw-grant select { flex:none; width:144px }
.gw-assist .gw-boardhead { flex-wrap:wrap;gap:6px }
.gw-assist button:where(:not(.gw-compose *)).gw-collapse { border:none; padding:0; font:inherit; background:none }
.gw-assist .gw-switch { display:flex; gap:2px; border-radius:10px; background:color-mix(in srgb,currentColor 6%,transparent); padding:3px }
.gw-assist .gw-switch button { border:0; color:var(--gw-muted); background:none; padding:6px 10px; min-height:32px; border-radius:8px }
.gw-assist .gw-switch .gw-on { background:var(--gw-card); color:inherit; box-shadow:0 1px 3px #0001 }
.gw-assist .gw-lane { margin:18px 0 }
.gw-assist .gw-lane>h4 { display:flex; align-items:center; gap:7px; margin-bottom:9px }
.gw-assist .gw-grid { display:grid; gap:12px; grid-template-columns:repeat(auto-fill,minmax(min(235px,100%),1fr)); align-items:stretch }
.gw-assist .gw-task { display:flex; flex-direction:column; margin:0; padding:8px 15px 3px; box-shadow:0 2px 5px #00000005 }
.gw-assist .gw-cardtop { min-height:38px; gap:3px }
.gw-assist .gw-cardtop .gw-quiet { color:var(--gw-muted); font-size:12px }
.gw-assist .gw-task .gw-badge { display:flex; align-items:center; gap:6px; font-size:12px; padding:2px 7px }
.gw-assist .gw-badge:before { content:""; width:6px; height:6px; border-radius:50%; background:currentColor }
.gw-assist .gw-task button.gw-cardtext { flex:1; padding:3px 0 7px;display:flex; flex-direction:column;align-items:stretch;justify-content:flex-start;text-align:start;border:0; background:none; text-decoration:none; font-size:14px; line-height:1.5;overflow-wrap:anywhere }
.gw-assist .gw-title { font-size:15px;font-weight:600 }
.gw-assist .gw-task:not(.gw-expanded) :is(.gw-title,.gw-summary) { display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden }
.gw-assist .gw-task:not(.gw-expanded) .gw-summary { -webkit-line-clamp:3; font-weight:400 }
.gw-assist .gw-place { font-size:12px; color:var(--gw-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap }
.gw-assist .gw-expanded { grid-column:1 / -1 }
.gw-assist .gw-expanded .gw-place, .gw-assist .gw-budget { white-space:normal }
.gw-assist .gw-more { display:flex; gap:4px; align-items:center;margin-top:auto;color:var(--gw-muted);font-size:12px }
.gw-assist button:where(:not(.gw-compose *)).gw-cardtext:hover .gw-more { color:var(--gw-accent) }
.gw-assist .gw-cardfoot { border-top:1px solid var(--gw-line); gap:3px }
.gw-assist .gw-cardfoot time { font-size:12px; font-variant-numeric:tabular-nums }
.gw-assist .gw-hint { margin:12px 0;font-size:12px }
@container (300px <= width < 510px) {
  .gw-assist .gw-grid { grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px }
  .gw-assist .gw-grid article { padding:4px 10px 0 }
  .gw-assist .gw-task .gw-title { font-size:14px }
  .gw-assist .gw-task button.gw-cardtext { font-size:13px }
  .gw-assist .gw-task .gw-badge { font-size:11px; gap:4px; padding:2px 5px }
  .gw-assist .gw-cardfoot button { font-size:12px }
}

@container (width < 510px) {
  .gw-assist .gw-page { padding-top:16px }
  .gw-assist h2:where(:not(.gw-compose *)) { font-size:19px }
  .gw-assist .gw-source { grid-template-columns:1fr }
  .gw-assist article:where(:not(.gw-compose *)), .gw-assist .gw-source { padding:12px 14px }
  .gw-assist :is(select,input:not([type=checkbox])):where(:not(.gw-compose *)) { font-size:16px }
  .gw-assist button:where(:not(.gw-compose *)) { min-height:42px }
  .gw-assist .gw-grant select { width:150px }
  .gw-assist .gw-task .gw-row:last-child { flex-wrap:wrap; gap:4px }
}

.gw-assist:not(.gw-embedded) .gw-head {
  position:sticky; top:0; z-index:2; padding-top:6px; background:var(--dsw-alias-bg-base,#fafbfc)
}
.gw-assist:not(.gw-embedded) { scroll-padding-top:110px }
.gw-assist.gw-monitor { scroll-padding-top:54px; font-size:13px }
.gw-monitor .gw-page { max-width:none; padding:0 clamp(10px,3cqw,18px) 24px }
.gw-monitor .gw-row.gw-nav { margin-top:0; gap:0; flex-wrap:wrap }
.gw-monitor .gw-nav button { min-height:38px; padding:6px clamp(6px,2cqw,12px); white-space:nowrap }
.gw-monitor .gw-panel-actions { display:flex; margin-inline-start:auto }
.gw-monitor .gw-panel-actions button { width:32px; padding:0 }
.gw-monitor .gw-panel-actions button:hover { background:color-mix(in srgb,currentColor 5%,transparent); color:inherit; border-radius:8px }
.gw-monitor .gw-grid { grid-template-columns:minmax(0,1fr); gap:10px }
.gw-monitor .gw-grid article { padding:6px 12px 0 }
.gw-monitor .gw-overview section { margin:18px 0 }
.gw-monitor h3 { font-size:14px; margin:0 0 8px }
.gw-monitor .gw-overview article { padding:12px; border-radius:12px; margin:8px 0 }
.gw-monitor .gw-overview :is(strong,article p,.gw-peek-summary) { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:3; overflow:hidden; margin:5px 0 }
.gw-monitor .gw-peek-summary { color:var(--gw-muted); font-weight:400 }
.gw-monitor button.gw-peek { display:block; width:100%; padding:0 0 8px; border:0; background:none; text-align:start; line-height:1.55; overflow-wrap:anywhere }
.gw-monitor button.gw-peek:enabled:hover { text-decoration:none }
.gw-monitor button.gw-peek:hover .gw-more { color:var(--gw-accent) }
.gw-monitor .gw-overview .gw-link { font-size:13px; padding:4px 0; min-height:30px }
dialog.gw-drawer { inset:0 0 0 auto; margin:0; width:min(92vw,390px); height:100dvh; max-height:none; padding:0; border:none; background:transparent }
dialog.gw-drawer::backdrop { background:#0005 }

.gw-assist .gw-home { padding-top:22px }
.gw-assist .gw-compose { display:flex; flex-direction:column; min-width:0; font-size:16px; overflow-wrap:normal }
.gw-page:not(.gw-chatting) .gw-compose [data-conversation-content] { flex:none; height:auto; min-height:0; overflow:visible }
.gw-page:not(.gw-chatting) .gw-compose [data-composer-input] { min-height:88px }
.gw-compose [data-composer-placeholder] { white-space:normal; display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:3; color:var(--gw-muted) }
.gw-assist .gw-page.gw-chatting { display:flex; flex-direction:column; height:100%; max-width:1380px; padding:6px 20px 0 }
.gw-chatting .gw-head { flex:none }
.gw-chatting .gw-nav { margin-top:0 }
.gw-assist .gw-chatting .gw-home { display:flex; flex:1; min-height:0; padding-top:0 }
.gw-chatting .gw-compose { flex:1; min-height:0 }
.gw-chatting .gw-overview { width:clamp(266px,26cqw,340px); overflow:auto; border-inline-start:1px solid var(--gw-line); padding:18px 0 24px 18px }
.gw-chatting .gw-overview .gw-grid { grid-template-columns:1fr }
.gw-chatting .gw-overview .gw-brief { margin:0 }
.gw-assist .gw-brief { margin:0 8px; align-items:baseline }
.gw-assist .gw-brief details { color:var(--gw-muted);font-size:13px }
.gw-assist .gw-brief button { flex:none; font-size:13px }
.gw-assist .gw-idle { padding:10px 0; border-bottom:1px solid var(--gw-line); margin-top:18px }
.gw-assist .gw-home button.gw-watch { display:none }
@container (width < 800px) {
  .gw-assist .gw-page.gw-chatting { padding:0 8px }
  .gw-chatting .gw-home { flex-direction:column }
  .gw-assist .gw-home button.gw-watch { display:flex; flex:none; order:-2; min-height:34px; border:0; border-radius:0; padding:4px 8px; color:var(--gw-muted); background:none; font-size:12px }
  .gw-watch span:first-child { margin-inline-end:auto }
  .gw-chatting .gw-overview { order:-1; width:100%; max-height:38%; padding:8px 8px 14px; border:0; border-bottom:1px solid var(--gw-line) }
  .gw-chatting .gw-overview:not(.gw-watching) { display:none }
  .gw-chatting .gw-overview section,.gw-chatting .gw-idle { margin-top:8px }
  .gw-assist .gw-chat-actions { gap:8px }
  .gw-assist .gw-chat-actions button { gap:3px; padding:6px }
  @media (max-height: 540px) {
    .gw-chatting .gw-head > .gw-row:first-child { position:absolute; inset:6px 0 auto auto }
    .gw-chatting .gw-head h2, .gw-assist .gw-chatting .gw-chat-actions .gw-link,
    .gw-assist .gw-chatting .gw-nav .gw-refresh { display:none }
    .gw-chatting .gw-overview { max-height:20%; padding-block:0 }
  }
}
.gw-home button.gw-glance { display:flex; gap:7px; flex-direction:column; align-items:flex-start; justify-content:flex-start; text-align:start; padding:16px; border-radius:15px; min-height:98px; line-height:1.55 }
.gw-home button.gw-glance:hover { border-color:var(--gw-accent); text-decoration:none }
.gw-home .gw-glance b,.gw-home .gw-glance span { display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; max-width:100% }
.gw-home .gw-glance span { color:var(--gw-muted); font-size:13px; -webkit-line-clamp:3 }
.gw-home .gw-grid { margin-top:6px }
.gw-groups label { display:flex; gap:8px; align-items:center; padding:6px 0 }
.gw-groups details { padding-left:24px; max-height:240px; overflow:auto }
.gw-groups summary { color:var(--gw-muted); font-size:13px }
.gw-groups .gw-danger { flex:none }
.gw-assist section[aria-label=项目概览] .gw-task {margin-top:12px}
@container (width < 510px) {
  .gw-assist .gw-nav button { padding:5px 7px; gap:3px }
  .gw-assist .gw-nav small {font-size:11px}
  .gw-assist .gw-home { padding-top:14px }
  .gw-compose [data-composer-placeholder] { -webkit-line-clamp:2 }
  .gw-home .gw-grid {grid-template-columns:1fr}
  .gw-home button.gw-glance {min-height:0;padding:12px}
}
`

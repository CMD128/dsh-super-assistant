"use strict";
(() => {
  // src/patrol-defaults.ts
  var patrolDefaults = {
    time: "09:00",
    everyDays: 1,
    staleDays: 7,
    forgottenDays: 3,
    dueHours: 24,
    repeatDays: 3,
    nudge: false,
    exclude: []
  };

  // src/follow-defaults.ts
  var followDefaults = { minutes: 60, automatic: 10, questions: 3 };

  // src/styles.ts
  var css = `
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
.gw-assist section[aria-label=\u9879\u76EE\u6982\u89C8] .gw-task {margin-top:12px}
@container (width < 510px) {
  .gw-assist .gw-nav button { padding:5px 7px; gap:3px }
  .gw-assist .gw-nav small {font-size:11px}
  .gw-assist .gw-home { padding-top:14px }
  .gw-compose [data-composer-placeholder] { -webkit-line-clamp:2 }
  .gw-home .gw-grid {grid-template-columns:1fr}
  .gw-home button.gw-glance {min-height:0;padding:12px}
}
`;

  // src/client.ts
  var tabs = ["\u9996\u9875", "\u4EFB\u52A1", "\u9879\u76EE", "\u8BBE\u7F6E"];
  var pkg = "dsh-gw-assistant";
  var permissions = {
    none: ["\u4E0D\u5F00\u653E", "\u52A9\u7406\u770B\u4E0D\u5230\u8FD9\u4E2A\u5DE5\u4F5C\u533A"],
    read: ["\u5141\u8BB8\u9605\u8BFB", "\u770B\u72B6\u6001\u3001\u5BF9\u8BDD\u548C\u8FDB\u5EA6\uFF0C\u4E0D\u80FD\u4EA4\u529E"],
    manage: ["\u5141\u8BB8\u7BA1\u7406", "\u770B\u72B6\u6001\u3001\u8BFB\u5BF9\u8BDD\u548C\u8FDB\u5EA6\uFF0C\u4E5F\u80FD\u4EA4\u529E\u548C\u505C\u6B62\u672C\u8F6E"]
  };
  var namespace = "gwAssistant";
  var preset = "gw-assistant";
  var states = {
    pending: "\u5F85\u4EA4\u529E",
    delivered: "\u5DF2\u9001\u8FBE",
    running: "\u6267\u884C\u4E2D",
    blocked: "\u5F85\u5904\u7406",
    failed: "\u5931\u8D25",
    cancelled: "\u5DF2\u53D6\u6D88",
    review: "\u5F85\u6838\u5BF9",
    completed: "\u6267\u884C\u65B9\u62A5\u5B8C\u6210",
    partial: "\u90E8\u5206\u5B8C\u6210",
    closed: "\u5DF2\u7ED3\u675F\u8DDF\u8E2A"
  };
  var confirmLabels = {
    project: "\u786E\u8BA4\u521B\u5EFA",
    message: "\u786E\u8BA4\u53D1\u9001",
    task: "\u786E\u8BA4\u4EA4\u529E",
    schedule: "\u786E\u8BA4\u5B9A\u65F6\u64CD\u4F5C",
    write: "\u786E\u8BA4\u5199\u5165",
    forget: "\u786E\u8BA4\u5220\u9664"
  };
  var methods = [
    "changes",
    "pin",
    "control",
    "ack",
    "generateBrief",
    "patrol",
    "monitor",
    "home",
    "snapshot",
    "save",
    "submit",
    "dismiss",
    "closeReview",
    "setHidden",
    "overview"
  ];
  var codec = (name) => ({
    mode: "strict",
    typeSymbol: pkg + "#" + name,
    create: () => ({ parse: (data) => data })
  });
  var contribution = {
    package: pkg,
    descriptors: methods.map((method) => ({
      id: pkg + "#" + namespace + "/" + method,
      namespace,
      service: namespace,
      method,
      description: "\u79C1\u4EBA\u52A9\u7406 " + method,
      invocation: { kind: "direct" },
      ...method === "changes" ? { mode: "stream", cancellation: { parameter: "signal" } } : {},
      parameters: method === "changes" ? [] : [
        {
          name: "request",
          wire: "request",
          source: "json",
          description: "request",
          codec: codec(method)
        }
      ],
      result: codec("Snapshot")
    }))
  };
  function factory(require2) {
    const {
      createElement: h,
      createContext,
      useContext,
      useState,
      useEffect,
      useLayoutEffect,
      useRef,
      Fragment,
      useSyncExternalStore
    } = require2("react");
    const icon = (d, size = 18) => h(
      "svg",
      {
        width: size,
        height: size,
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.7,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        "aria-hidden": true
      },
      h("path", { d })
    );
    const mark = ({ size = 20 }) => icon("M12 2c1 6 4 9 10 10-6 1-9 4-10 10-1-6-4-9-10-10 6-1 9-4 10-10ZM19 3v4m-2-2h4", size);
    async function apply(ctx) {
      await ctx.remote.$mount(contribution);
      const remote = ctx.get("remote." + namespace);
      const start = () => ctx.uiWorkspace.startSession(void 0, { agentPreset: preset });
      const open = (id) => ctx.uiWorkspace.openSession(id);
      let storeVersion = 0;
      const watchers = /* @__PURE__ */ new Set();
      const activity = (sessionId) => watchers.forEach((fn) => fn(sessionId));
      ctx.effect(() => {
        const stream = ctx.remote.$stream({
          name: pkg,
          open: (signal) => remote.changes(signal),
          ended: () => new Error("\u52A9\u7406\u66F4\u65B0\u901A\u77E5\u5DF2\u65AD\u5F00")
        });
        async function listen() {
          for await (const item of stream) {
            item.accept();
            storeVersion++;
            activity("");
          }
        }
        void listen().catch((error) => console.warn("\u52A9\u7406\u540C\u6B65\u5931\u8D25", error));
        return () => stream.dispose();
      });
      ctx.remote.$on("api-session/added", () => {
        activity("");
      });
      ctx.remote.$on("api-session/removed", () => activity(""));
      ctx.remote.$on("api-session/status", activity);
      ctx.remote.$on("api-session/activity", activity);
      function projectRows(snap, filter) {
        const allowed = new Set(snap.settings.workspaces.map((g) => g.id));
        const group = snap.settings.groups?.find((g) => "group:" + g.name === filter);
        return snap.sessions.filter(
          (s) => !s.assistant && allowed.has(s.workspaceId) && (!filter || (group ? group.members.some(
            (m) => m.workspaceId === s.workspaceId && (!m.sessionId || m.sessionId === s.id)
          ) : s.workspaceId === filter))
        ).sort((a, b) => Number(b.busy) - Number(a.busy) || (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
      }
      function Controls({ live }) {
        const [note, setNote] = useState("");
        const [pending, setPending] = useState(false);
        if (!live) return null;
        async function send(action) {
          setPending(true);
          try {
            const res = await remote.control({ ref: live.ref, action });
            if (!res.ok) throw Error(res.error.message);
            setNote(res.value.notice);
            activity("");
          } catch (e) {
            setNote(e instanceof Error ? e.message : String(e));
          } finally {
            setPending(false);
          }
        }
        return h(
          "div",
          { className: "gw-controls" },
          live.activity && h("p", { style: { color: live.alert ? "var(--gw-error)" : void 0 } }, live.activity),
          live.stopping ? h("small", null, "\u6B63\u5728\u505C\u6B62\uFF0C\u7B49\u5F85\u4E2D\u65AD\u56DE\u6267") : live.ref && h(
            "div",
            { className: "gw-row" },
            h(
              "button",
              {
                type: "button",
                disabled: pending,
                onClick: () => send("stop"),
                style: { color: "var(--gw-error)" }
              },
              "\u505C\u6B62\u672C\u8F6E"
            ),
            h(
              "button",
              { type: "button", disabled: pending, onClick: () => send("report") },
              "\u8BA9\u5B83\u5148\u6C47\u62A5"
            ),
            live.managedTask && h(
              "button",
              {
                type: "button",
                className: "gw-link",
                disabled: pending,
                onClick: () => send(live.auto ? "disarm" : "arm")
              },
              live.auto ? "\u5173\u95ED\u81EA\u52A8\u505C\u6B62" : "\u91CD\u590D\u65F6\u81EA\u52A8\u505C\u6B62"
            ),
            live.alert && live.managedTask && h(
              "button",
              { type: "button", className: "gw-link", disabled: pending, onClick: () => send("mute") },
              "\u672C\u6B21\u7EE7\u7EED"
            )
          ),
          note && h("small", { role: "status" }, note)
        );
      }
      const visibleResults = /* @__PURE__ */ new Set();
      const visibilityListeners = /* @__PURE__ */ new Set();
      function subscribeVisibility(fn) {
        visibilityListeners.add(fn);
        return () => {
          visibilityListeners.delete(fn);
        };
      }
      function visible(key) {
        return [...visibleResults].some((el) => el.getAttribute("data-result") === key);
      }
      function ReadButton({ report }) {
        const [error, setError] = useState("");
        async function ack() {
          try {
            const res = await remote.ack({ taskId: report.taskId, receipt: report.receipt });
            if (!res.ok) throw Error(res.error.message);
            setError("");
            activity("");
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
          }
        }
        return h(
          Fragment,
          null,
          h(
            "button",
            {
              type: "button",
              className: "gw-link",
              title: report.archiveOnRead ? "\u5DF2\u8BFB\u540E\u6536\u8FDB\u300C\u5DF2\u9690\u85CF\u300D\uFF0C\u4FDD\u7559\u4EA4\u529E\u7ED3\u679C" : "\u6807\u4E3A\u5DF2\u8BFB",
              onClick: ack
            },
            "\u5DF2\u8BFB"
          ),
          error && h("small", { role: "alert" }, error)
        );
      }
      function Receipts({ sessionId }) {
        const value = useFeed();
        const home = useContext(HomeContext);
        const report = useSyncExternalStore(
          subscribeVisibility,
          () => typeof value === "string" ? void 0 : value.reports.find((r) => !visible(r.taskId + "/" + r.receipt))
        );
        if (home || typeof value === "string" || value.callerId !== sessionId) return null;
        if (!report) {
          const item = value.reminders[0];
          if (sessionId !== value.main || !item) return null;
          return h(
            "div",
            { className: "gw-assist gw-embedded gw-receipt", role: "status" },
            h(
              "div",
              { className: "gw-strip" },
              h(
                "button",
                { type: "button", className: "gw-link", onClick: () => showPage({ tab: "\u9996\u9875" }) },
                h("b", null, "\u5DE1\u67E5 ", value.reminders.length, " \xB7 ", item.type),
                "\u3000",
                item.title,
                h("small", null, item.summary)
              )
            )
          );
        }
        return h(
          "div",
          { className: "gw-assist gw-embedded gw-receipt", role: "status" },
          h(
            "div",
            { className: "gw-strip" },
            h(
              "button",
              {
                type: "button",
                className: "gw-link",
                onClick: () => showPage({
                  tab: "\u4EFB\u52A1",
                  expanded: report.taskId,
                  history: report.hidden
                })
              },
              h(
                "b",
                null,
                "\u56DE\u6267 ",
                value.reports.length,
                " \xB7 ",
                report.status === "cancelled" ? "\u5DF2\u4E2D\u65AD" : report.status === "running" ? "\u7591\u4F3C\u91CD\u590D" : states[report.status]
              ),
              "\u3000",
              report.title,
              h("small", null, report.ai ? "AI \u603B\u7ED3 \xB7 " + report.ai : report.summary)
            ),
            h(ReadButton, { report })
          )
        );
      }
      const resultKind = "gw-assistant-result";
      ctx.uiConversation.events.register({
        kind: resultKind,
        target: "chat",
        match: {
          "plugin:gw-assistant/result": (e) => e.ignorable && typeof e.data?.taskId === "string" && Number.isSafeInteger(e.data.receipt) ? { id: String(e.seq), role: "start" } : null
        },
        start: (_context, match) => match.event.data,
        update: (context) => context.state,
        buildViewNode: (context) => context.start && {
          key: context.key,
          id: context.id,
          target: "chat",
          kind: resultKind,
          anchorSeq: context.start.event.seq,
          location: { kind: "session" },
          visibility: "visible",
          data: context.state
        }
      });
      function ResultMessage({
        sessionId,
        node
      }) {
        const value = useFeed();
        const report = typeof value !== "string" && value.callerId === sessionId ? value.messages[node.data.taskId] : void 0;
        const el = useRef(null);
        const current = report?.receipt === node.data.receipt;
        useEffect(() => {
          const card = el.current;
          if (!current || !card || !report?.unread) return;
          function mark2(element, show2) {
            if (visibleResults.has(element) === show2) return;
            if (show2) visibleResults.add(element);
            else visibleResults.delete(element);
            visibilityListeners.forEach((fn) => fn());
          }
          const observer = new IntersectionObserver((entries) => mark2(card, entries.at(-1).isIntersecting));
          observer.observe(card);
          return () => {
            observer.disconnect();
            mark2(card, false);
          };
        }, [current, report?.unread, node.data.receipt, node.data.taskId]);
        if (!report || !current) return null;
        if (report.reportStatus === "spoken")
          return h(
            "div",
            { className: "gw-assist gw-embedded gw-source" },
            h(
              "button",
              {
                type: "button",
                className: "gw-link",
                title: report.title,
                onClick: () => open(report.sessionId)
              },
              "\u21B3 \u6765\u81EA ",
              report.workspace ?? "\u6267\u884C\u4F1A\u8BDD",
              " \xB7 \u67E5\u770B\u539F\u6587"
            ),
            h(
              "button",
              {
                type: "button",
                className: "gw-link",
                onClick: () => showPage({ tab: "\u4EFB\u52A1", expanded: report.taskId, history: report.hidden })
              },
              "\u67E5\u770B\u4EFB\u52A1"
            ),
            report.unread && report.status === "review" && h(ReadButton, { report })
          );
        const long = report.text.length > 260 || report.text.split("\n").length > 5;
        const state = report.status === "cancelled" ? "\u5DF2\u4E2D\u65AD" : states[report.status];
        const show = () => showPage({ tab: "\u4EFB\u52A1", expanded: report.taskId, history: report.hidden });
        return h(
          "div",
          {
            ref: el,
            className: "gw-assist gw-embedded gw-result",
            "data-result": report.taskId + "/" + report.receipt,
            "data-unread": report.unread
          },
          h(
            "div",
            { className: "gw-row" },
            h(
              "button",
              { type: "button", className: "gw-link gw-result-label", onClick: show },
              [
                report.reportStatus === "fallback" ? "\u4E3B\u52A8\u6C47\u62A5\u672A\u5B8C\u6210\uFF0C\u5DF2\u4FDD\u7559\u56DE\u6267" : "\u4EA4\u529E\u7ED3\u679C",
                report.workspace,
                state
              ].filter(Boolean).join(" \xB7 ")
            ),
            h(
              "div",
              { className: "gw-actions" },
              report.unread && h(ReadButton, { report }),
              h("button", { type: "button", className: "gw-link", onClick: show }, "\u67E5\u770B\u4EFB\u52A1")
            )
          ),
          h("strong", { title: report.title }, report.title.replace(/https?:\/\/\S+/g, "\u94FE\u63A5")),
          report.ai && h("div", null, "\u52A9\u7406\u6C47\u62A5 \xB7 " + report.ai),
          long || report.ai ? h(
            Fragment,
            null,
            !report.ai && h("div", null, report.summary),
            h("details", null, h("summary", null, "\u5C55\u5F00\u6267\u884C\u65B9\u7B54\u590D"), h("div", null, report.text))
          ) : h("div", null, report.text),
          h(
            "button",
            { type: "button", className: "gw-link gw-origin", onClick: () => open(report.sessionId) },
            "\u8FDB\u5165\u6267\u884C\u4F1A\u8BDD"
          )
        );
      }
      ctx.slots.inject(
        "conversation.chat.node",
        () => ctx.slots.register({ name: "conversation.chat.node", key: resultKind }, ResultMessage)
      );
      const dock = "conversation.input.dock";
      ctx.slots.inject(dock, () => ctx.slots.register({ name: dock, id: pkg, order: -20 }, Receipts));
      function ProjectDetail({ session }) {
        const [expanded, setExpanded] = useState(false);
        const [status, setStatus] = useState();
        const [error, setError] = useState("");
        useEffect(() => {
          if (!expanded) return;
          let current = true;
          async function load() {
            try {
              const result = await remote.overview({
                workspaceId: session.workspaceId,
                sessionId: session.id,
                offset: 0
              });
              if (!result.ok) throw Error(result.error.message);
              if (current) setStatus(result.value.sessions[0].status);
            } catch (e) {
              if (current) setError(e instanceof Error ? e.message : String(e));
            }
          }
          void load();
          return () => {
            current = false;
          };
        }, [expanded, session.id, session.workspaceId]);
        const active = status?.todos?.find((t) => t.status === "in_progress");
        return h(
          "div",
          null,
          h(
            "button",
            {
              className: "gw-link",
              "aria-expanded": expanded,
              onClick: () => {
                setExpanded(!expanded);
                setStatus(void 0);
                setError("");
              }
            },
            expanded ? "\u6536\u8D77\u8FDB\u5EA6" : "\u67E5\u770B\u8FDB\u5EA6"
          ),
          expanded && (error ? h("p", { role: "alert" }, error) : !status ? h("small", null, "\u6B63\u5728\u8BFB\u53D6\u2026") : h(
            "div",
            { className: "gw-body" },
            h(Controls, { live: status.live }),
            status.pending.length > 0 && h("strong", null, "\u7B49\u5F85\u5904\u7406"),
            status.goal && h("p", null, "\u76EE\u6807 \xB7 ", status.goal.objective),
            ...[status.instructions.at(-1), status.lastRelay].filter((m) => m !== void 0).sort((a, b) => b.seq - a.seq).map(
              (m) => h(
                "div",
                { key: m.seq },
                h("small", null, m.role === "relay" ? "\u4F1A\u8BDD\u8F6C\u4EA4" : "\u4F60\u7684\u6307\u4EE4", " \xB7 #", m.seq),
                h("div", null, m.text, m.clipped && "\u2026")
              )
            ),
            active && h("p", null, "\u6B63\u5728\u505A \xB7 ", active.content),
            status.lastTool && h("p", null, status.lastTool.name, " \xB7 ", status.lastTool.evidence),
            status.lastReply ? h("details", null, h("summary", null, "\u6700\u8FD1\u56DE\u590D"), status.lastReply.text) : !status.instructions.length && !status.goal && !status.lastRelay && h("p", null, "\u6682\u65E0\u8FDB\u5EA6")
          ))
        );
      }
      function Page(host) {
        const { embedded = false, initial, renderFactorySlot, monitor } = host;
        const [scanning, setScanning] = useState(false);
        async function fullScan() {
          if (scanning) return;
          setScanning(true);
          setError("");
          try {
            const result = await remote.patrol({ action: "scan" });
            if (!result.ok) throw Error(result.error.message);
            setData(
              (current) => current?.revision === result.value.revision ? { ...current, patrol: result.value.patrol } : current
            );
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
          } finally {
            setScanning(false);
          }
        }
        const [generating, setGenerating] = useState(false);
        async function generateBrief() {
          if (generating) return;
          setGenerating(true);
          setError("");
          try {
            const result = await remote.generateBrief({});
            if (!result.ok) throw Error(result.error.message);
            setData(
              (current) => current && current.revision === result.value.revision ? { ...current, briefing: result.value.briefing } : current
            );
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
          } finally {
            setGenerating(false);
          }
        }
        const [picker, setPicker] = useState();
        const [data, setData] = useState();
        const [keepSchedules, setKeepSchedules] = useState(false);
        const [edit, setEdit] = useState();
        const [tab, setTab] = useState(embedded ? "\u8BBE\u7F6E" : initial?.tab ?? "\u9996\u9875");
        const overview = !!monitor && tab === "\u9996\u9875";
        const composer = initial?.composer === true;
        const [chatId, setChatId] = useState(initial?.chatId ?? "");
        const [watching, setWatching] = useState(false);
        const settingsTab = tab === "\u8BBE\u7F6E";
        const projectsTab = tab === "\u9879\u76EE";
        const container = useRef(null);
        const restore = useRef(initial?.scroll);
        const overviewReady = useSyncExternalStore(
          subscribe,
          () => overview ? feed?.callerId === monitor?.sessionId && !feed?.compact : false
        );
        useLayoutEffect(() => {
          if (picker === void 0) return;
          const drawer = container.current?.closest("dialog.gw-drawer");
          if (!drawer?.open) return;
          drawer.close();
          drawer.show();
          return () => {
            if (!drawer.isConnected || !drawer.open) return;
            drawer.close();
            drawer.showModal();
          };
        }, [picker]);
        const reveal = useRef(void 0);
        const requestId = useRef(0);
        const synced = useRef(storeVersion);
        const [reading, setReading] = useState(false);
        const [history2, setHistory] = useState(initial?.history ?? false);
        const [collapsed, setCollapsed] = useState(false);
        const [expanded, setExpanded] = useState(initial?.expanded ?? "");
        const [projectId, setProjectId] = useState(initial?.projectId ?? "");
        const [offset, setOffset] = useState(initial?.offset ?? 0);
        const [pending, setPending] = useState(false);
        const [error, setError] = useState("");
        const [notice, setNotice] = useState("");
        const [earlyMain, setEarlyMain] = useState("");
        useEffect(() => {
          if (!composer || data || tab !== "\u9996\u9875") return;
          let live = true;
          remote.home({}).then((res) => {
            if (live && res.ok && res.value) {
              updateMain(res.value);
              setEarlyMain(res.value);
            }
          }).catch((e) => {
            if (live) setError(e.message);
          });
          return () => {
            live = false;
          };
        }, [!!data, tab]);
        const feedback = useRef(null);
        useEffect(() => {
          if (error || notice) feedback.current?.scrollIntoView({ block: "center" });
        }, [error, notice]);
        async function run(method, request = {}) {
          const id = ++requestId.current;
          const version = storeVersion;
          setReading(method === "snapshot");
          setPending(method !== "snapshot");
          setError("");
          setNotice("");
          try {
            const result = await remote[method](request);
            if (id !== requestId.current) return;
            if (!result.ok) throw new Error(result.error.message);
            synced.current = version;
            const snapshot = result.value;
            const focus = reveal.current ?? (!data && initial?.expanded);
            if (focus) {
              const target = snapshot.tasks.find((t) => t.id === focus);
              if (target) setHistory((target.hideAt ?? Infinity) <= Date.now());
            }
            setData(snapshot);
            const invalidFilter = projectId && !snapshot.settings.groups?.some((g) => "group:" + g.name === projectId) && (!snapshot.settings.workspaces.some((w) => w.id === projectId) || !snapshot.workspaces.some((w) => w.id === projectId));
            if (invalidFilter) {
              setProjectId("");
              setOffset(0);
            }
            if (!embedded || method === "save") updateMain(result.value.settings.main);
            if (method !== "snapshot") activity("");
            if (method === "save") {
              setEdit(void 0);
              setKeepSchedules(false);
            }
            setNotice(
              {
                snapshot: "",
                pin: "",
                patrol: "",
                save: "\u8BBE\u7F6E\u5DF2\u4FDD\u5B58",
                submit: "\u64CD\u4F5C\u5DF2\u786E\u8BA4\uFF0C\u8BF7\u6838\u5BF9\u7ED3\u679C",
                dismiss: "\u5DF2\u4E22\u5F03\u8349\u7A3F",
                setHidden: "",
                closeReview: "\u5DF2\u7ED3\u675F\u8DDF\u8E2A\uFF0C\u76EE\u6807\u4F1A\u8BDD\u672A\u88AB\u4E2D\u6B62"
              }[method]
            );
          } catch (err) {
            if (id === requestId.current) setError(err instanceof Error ? err.message : String(err));
          } finally {
            if (id === requestId.current) {
              setPending(false);
              setReading(false);
            }
          }
        }
        useEffect(() => {
          if (!overview) void run("snapshot");
        }, []);
        useEffect(() => {
          if (!container.current || !overview && !data) return;
          if (reveal.current && tab === "\u4EFB\u52A1" && !reading) {
            container.current.querySelector(".gw-expanded")?.scrollIntoView({ block: "start" });
            reveal.current = void 0;
          }
          if (restore.current === void 0 || overview && !overviewReady) return;
          container.current.scrollTop = restore.current;
          restore.current = void 0;
        }, [data, tab, reading, overview, overviewReady]);
        useEffect(() => {
          if (overview || !data || settingsTab && edit || pending || reading || generating) return;
          let stopped = false, loading = false;
          let timer;
          const refreshBoard = async () => {
            timer = void 0;
            if (stopped || loading || document.hidden) return;
            loading = true;
            try {
              const version = storeVersion;
              const result = await remote.snapshot({});
              if (stopped) return;
              if (!result.ok) throw Error(result.error.message);
              synced.current = version;
              updateMain(result.value.settings.main);
              setData(result.value);
            } catch (err) {
              loading = false;
              if (!stopped) {
                synced.current = storeVersion;
                setError(err instanceof Error ? err.message : String(err));
              }
            }
          };
          const tracked = new Set(data.tasks.filter((t) => !t.canHide).map((t) => t.sessionId));
          const changed = (sessionId) => {
            if (timer !== void 0 || sessionId && (projectsTab || settingsTab) || sessionId && !tracked.has(sessionId) && !data.sessions.some((s) => s.assistant && s.id === sessionId))
              return;
            timer = window.setTimeout(refreshBoard, 800);
          };
          watchers.add(changed);
          if (synced.current !== storeVersion) changed("");
          document.addEventListener("visibilitychange", refreshBoard);
          const now = Date.now();
          const deadlines = data.tasks.flatMap((t) => t.hideAt && t.hideAt > now ? [t.hideAt] : []);
          const expiry = deadlines.length ? window.setTimeout(refreshBoard, Math.min(...deadlines) - now + 1) : void 0;
          const live = !error && !projectsTab && !settingsTab && (data.tasks.some((t) => ["running", "delivered", "pending"].includes(t.status)) || data.sessions.some((s) => s.assistant && s.busy));
          const follow = live ? window.setTimeout(refreshBoard, 8e3) : !error && tab === "\u9996\u9875" && data.settings.briefing && data.settings.briefing.mode !== "manual" ? window.setTimeout(refreshBoard, 6e4) : void 0;
          return () => {
            stopped = true;
            watchers.delete(changed);
            document.removeEventListener("visibilitychange", refreshBoard);
            window.clearTimeout(timer);
            window.clearTimeout(expiry);
            window.clearTimeout(follow);
          };
        }, [data, tab, pending, reading, generating, error, edit]);
        const refresh = () => run("snapshot");
        function selectTab(next, filter) {
          if (next === tab && filter === void 0) return;
          if (filter !== void 0) {
            setProjectId(filter);
            setOffset(0);
          }
          setTab(next);
          setNotice("");
          setError("");
          if (container.current) container.current.scrollTop = 0;
          if (monitor && next === "\u9996\u9875") return;
          if (next !== "\u8BBE\u7F6E" || !data || monitor && !edit) void refresh();
        }
        function position() {
          return {
            tab,
            composer,
            chatId,
            projectId,
            offset,
            history: history2,
            expanded,
            scroll: container.current?.scrollTop
          };
        }
        function inspect(id) {
          const from = position();
          monitor?.close?.();
          if (id === monitor?.sessionId) return;
          visit(id, { ...from, monitorSession: monitor?.sessionId });
        }
        function viewTask(id) {
          reveal.current = id;
          setExpanded(id ?? "");
          setHistory(false);
          setCollapsed(false);
          selectTab("\u4EFB\u52A1");
        }
        const main2 = data?.sessions.find((s) => s.id === data.settings.main && s.assistant);
        const homeId = data ? main2?.id : earlyMain;
        const chatting = tab === "\u9996\u9875" && !!homeId && homeId === chatId;
        const button = (text, action, cls = "", graphic) => h("button", { type: "button", className: cls, onClick: action, disabled: pending }, graphic, text);
        function reminders(snap) {
          const state = snap.patrol;
          if (!state) return null;
          return h(
            "section",
            { className: "gw-patrol" },
            h(
              "div",
              { className: "gw-row" },
              h("h3", null, "\u5DE1\u67E5\u63D0\u9192 ", h("small", null, state.items.length)),
              h(
                "button",
                {
                  type: "button",
                  className: "gw-link",
                  disabled: scanning || pending,
                  onClick: fullScan,
                  title: "\u91CD\u65B0\u68C0\u67E5\u6240\u6709\u672A\u6392\u9664\u7684\u53EF\u8BFB\u4F1A\u8BDD\uFF0C\u8C03\u7528\u9ED8\u8BA4\u6A21\u578B"
                },
                scanning ? "\u5DE1\u67E5\u4E2D\u2026" : "\u5168\u91CF\u5DE1\u67E5"
              )
            ),
            state.failed && h("small", { role: "alert" }, "\u6A21\u578B\u672A\u80FD\u5B8C\u6210\u8BC4\u4F30\uFF0C\u4FDD\u7559\u539F\u59CB\u63D0\u793A\u3002"),
            !!state.unavailable && h("small", { role: "alert" }, state.unavailable + " \u4E2A\u4F1A\u8BDD\u6682\u65F6\u65E0\u6CD5\u6838\u5BF9\u3002"),
            !state.items.length && h("p", null, state.last ? "\u6682\u65F6\u6CA1\u6709\u9700\u8981\u8DDF\u8FDB\u7684\u4E8B\u9879" : "\u6309\u8BBE\u7F6E\u81EA\u52A8\u5DE1\u67E5\uFF0C\u4E5F\u53EF\u4EE5\u624B\u52A8\u68C0\u67E5\u3002"),
            ...state.items.map(
              (item) => h(
                "article",
                { key: item.id },
                h(
                  "div",
                  { className: "gw-row" },
                  h(
                    "small",
                    null,
                    item.type,
                    " \xB7 ",
                    snap.workspaces.find((w) => w.id === item.workspaceId)?.name,
                    " / ",
                    item.title
                  ),
                  button("\u67E5\u770B\u4F1A\u8BDD", () => inspect(item.sessionId), "gw-link")
                ),
                h("p", null, item.summary),
                item.seq !== void 0 && h(
                  "details",
                  null,
                  h("summary", null, "\u67E5\u770B\u4F9D\u636E"),
                  h("small", null, "\u7528\u6237\u539F\u8BDD\u6458\u5F55 \xB7 \u8BB0\u5F55\u5E8F\u53F7 ", item.seq),
                  h("p", null, item.source),
                  item.revision && h("small", null, "\u6700\u8FD1\u6539\u671F \xB7 \u8BB0\u5F55\u5E8F\u53F7 ", item.revision.seq),
                  item.revision && h("p", null, item.revision.source),
                  item.weekOnly ? h("small", null, "\u53EA\u7EA6\u5B9A\u4E86\u5468\u6B21\uFF0C\u672A\u6307\u5B9A\u622A\u6B62\u65E5\u671F\u3002") : item.dayOnly && h("small", null, "\u672A\u8BC6\u522B\u5230\u5177\u4F53\u65F6\u523B\uFF0C\u6309\u4E3B\u673A\u65F6\u533A\u5F53\u5929\u7ED3\u675F\u524D\u4F30\u7B97\u3002")
                ),
                h(
                  "div",
                  { className: "gw-row" },
                  h(
                    "small",
                    null,
                    item.type === "\u4E34\u671F" ? item.dayOnly ? "\u9884\u8BA1\u65E5\u671F " : "\u622A\u6B62 " : "",
                    new Date(item.at).toLocaleString("zh-CN", {
                      dateStyle: "short",
                      timeStyle: item.dayOnly ? void 0 : "short",
                      timeZone: state.timeZone
                    }),
                    item.weekOnly && " \u5F00\u59CB\u7684\u4E00\u5468"
                  ),
                  h(
                    "div",
                    { className: "gw-actions" },
                    ...[
                      ["snooze", "\u660E\u5929\u63D0\u9192"],
                      ["ignore", "\u5FFD\u7565\u672C\u6B21"],
                      ["mute", "\u4E0D\u518D\u63D0\u9192"]
                    ].map(
                      ([action, label]) => h(
                        "button",
                        {
                          type: "button",
                          className: "gw-link",
                          key: action,
                          disabled: pending,
                          onClick: () => void run("patrol", { action, id: item.id })
                        },
                        label
                      )
                    )
                  )
                )
              )
            )
          );
        }
        function automation(snap, preview = false) {
          const list = snap.plans;
          if (!list.length && !snap.planError) return null;
          const display = preview ? list.filter((p) => p.next).slice(0, 3) : list;
          if (!display.length && !snap.planError) return null;
          return h(
            "section",
            { className: "gw-schedules", "aria-label": "\u81EA\u52A8\u5316\u8BA1\u5212" },
            h(
              "div",
              { className: "gw-row" },
              h("h3", null, preview ? "\u8FD1\u671F\u8BA1\u5212" : "\u5B9A\u65F6\u4EFB\u52A1", h("small", null, display.length)),
              button(
                "\u7BA1\u7406\u81EA\u52A8\u5316\u4EFB\u52A1",
                () => {
                  monitor?.close?.();
                  ctx.layout.selectPanel("schedules");
                },
                "gw-link"
              )
            ),
            snap.planError && h("p", { role: "alert" }, snap.planError),
            ...display.map(
              (p) => h(
                "div",
                { key: p.id, className: "gw-row gw-plan" },
                h(
                  "span",
                  { title: p.target },
                  h("strong", null, p.title),
                  h("small", null, p.target.split(" \xB7 session-")[0], " \xB7 ", p.rule)
                ),
                h(
                  "span",
                  null,
                  p.running ? "\u6267\u884C\u4E2D" : p.next ? "\u4E0B\u6B21 " + new Date(p.next).toLocaleString() : p.status === "paused" ? "\u5DF2\u6682\u505C" : "\u5DF2\u7ED3\u675F",
                  !preview && h(
                    "small",
                    null,
                    p.owned ? "\u52A9\u7406\u521B\u5EFA" : "\u539F\u751F\u8BA1\u5212",
                    p.lastDelivered ? " \xB7 \u6700\u8FD1\u9001\u8FBE " + new Date(p.lastDelivered).toLocaleString() : ""
                  )
                )
              )
            )
          );
        }
        function home(snap) {
          const tasks = snap.tasks.filter((t) => (t.hideAt ?? Infinity) > Date.now());
          const attention = tasks.filter(needsAction);
          const active = tasks.filter(inProgress);
          const brief = snap.briefing;
          const pendingCount = attention.length + snap.drafts.length;
          const message = brief?.text || (pendingCount ? "\u6709 " + pendingCount + " \u9879\u9700\u8981\u4F60\u5904\u7406\u3002" : active.length ? active.length + " \u9879\u4EFB\u52A1\u8FDB\u884C\u4E2D\u3002\u60F3\u4E86\u89E3\u54EA\u4E00\u9879\uFF1F" : "\u6709\u4EC0\u4E48\u60F3\u4EA4\u7ED9\u6211\uFF1F");
          const openTask = (id) => {
            setHistory(false);
            setCollapsed(false);
            setExpanded(id);
            selectTab("\u4EFB\u52A1");
          };
          const section = (name, items, drafts = false) => h(
            "section",
            null,
            h(
              "div",
              { className: "gw-row" },
              h("h3", null, name, h("small", null, drafts ? pendingCount : items.length)),
              button(
                "\u67E5\u770B\u4EFB\u52A1",
                () => {
                  setHistory(false);
                  setCollapsed(false);
                  selectTab("\u4EFB\u52A1");
                },
                "gw-link"
              )
            ),
            h(
              "div",
              { className: "gw-grid" },
              drafts && snap.drafts.length > 0 && h(
                "button",
                { className: "gw-glance", onClick: () => selectTab("\u4EFB\u52A1") },
                h("b", null, snap.drafts.length, " \u4EFD\u8349\u7A3F\u5F85\u786E\u8BA4"),
                h("span", null, "\u6838\u5BF9\u5185\u5BB9\u4E0E\u76EE\u6807")
              ),
              ...items.slice(0, 6).map(
                (t) => h(
                  "button",
                  { key: t.id, className: "gw-glance", onClick: () => openTask(t.id) },
                  h(
                    "small",
                    { "data-status": t.status },
                    states[t.status],
                    " \xB7 ",
                    snap.workspaces.find((w) => w.id === t.workspaceId)?.name
                  ),
                  h("b", null, t.title),
                  t.summary !== t.title && h("span", null, t.summary)
                )
              )
            )
          );
          const pins = snap.pins.flatMap((m) => {
            const w = snap.workspaces.find((w2) => w2.id === m.workspaceId);
            const s = m.sessionId ? snap.sessions.find((s2) => s2.workspaceId === m.workspaceId && s2.id === m.sessionId) : void 0;
            if (!w || !snap.settings.workspaces.some((g) => g.id === w.id) || m.sessionId && !s) return [];
            return [
              {
                key: s?.id ?? w.id,
                label: s?.title ?? w.name,
                rows: s ? [s] : projectRows(snap, w.id),
                go: () => s ? inspect(s.id) : selectTab("\u9879\u76EE", w.id)
              }
            ];
          });
          const links = [
            ...(snap.settings.groups ?? []).filter((g) => g.members.length > 0).map((g) => ({
              key: "group:" + g.name,
              label: g.name,
              rows: projectRows(snap, "group:" + g.name),
              go: () => selectTab("\u9879\u76EE", "group:" + g.name)
            })),
            ...pins
          ];
          return h(
            "div",
            { className: "gw-home" },
            main2 ? composer && h(Composer, { key: main2.id, id: main2.id, host, text: message, chatting, setChatId }) : h(
              "div",
              { className: "gw-blank" },
              h("h3", null, "\u9009\u62E9\u4E00\u4E2A\u4E3B\u4F1A\u8BDD"),
              h("p", null, "\u5DF2\u6709\u52A9\u7406\u4F1A\u8BDD\u53EF\u4EE5\u76F4\u63A5\u7ED1\u5B9A\uFF0C\u8349\u7A3F\u548C\u5386\u53F2\u5C06\u4FDD\u7559\u5728 DSH\u3002"),
              button("\u9009\u62E9\u4E3B\u4F1A\u8BDD", () => selectTab("\u8BBE\u7F6E"), "gw-link")
            ),
            chatting && h(
              "button",
              {
                type: "button",
                className: "gw-watch",
                "aria-expanded": watching,
                onClick: () => setWatching(!watching)
              },
              h("span", null, pendingCount + " \u5F85\u5904\u7406 \xB7 " + active.length + " \u8FDB\u884C\u4E2D"),
              h("span", null, watching ? "\u6536\u8D77\u76D1\u89C6" : "\u5C55\u5F00\u76D1\u89C6"),
              icon(watching ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6", 15)
            ),
            h(
              "aside",
              { className: watching ? "gw-overview gw-watching" : "gw-overview", "aria-label": "\u4EFB\u52A1\u4E0E\u5173\u6CE8" },
              main2 && h(
                "div",
                { className: "gw-row gw-brief" },
                brief?.text ? h(
                  "details",
                  null,
                  h(
                    "summary",
                    null,
                    "\u7B80\u62A5 \xB7 ",
                    new Date(brief.at).toLocaleString("zh-CN", {
                      dateStyle: "short",
                      timeStyle: "short"
                    })
                  ),
                  h("p", null, brief.text)
                ) : h("small", null, "\u4E3B\u4F1A\u8BDD \xB7 ", main2.title),
                tasks.some((t) => snap.settings.workspaces.some((w) => w.read && w.id === t.workspaceId)) && h(
                  "button",
                  {
                    type: "button",
                    className: "gw-link",
                    disabled: generating,
                    onClick: generateBrief,
                    title: "\u8C03\u7528 DSH \u9ED8\u8BA4\u6A21\u578B\uFF0C\u4F7F\u7528\u6A21\u578B\u989D\u5EA6"
                  },
                  generating ? "\u6B63\u5728\u751F\u6210\u2026" : "\u751F\u6210\u7B80\u62A5"
                )
              ),
              brief?.failed && h(
                "small",
                null,
                brief.text ? "\u4E0A\u6B21\u751F\u6210\u5931\u8D25\uFF0C\u4FDD\u7559\u4E86\u6B64\u524D\u7684\u7B80\u62A5\u3002" : "\u4E0A\u6B21\u751F\u6210\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5\u9ED8\u8BA4\u6A21\u578B\u3002"
              ),
              reminders(snap),
              automation(snap, true),
              pendingCount > 0 && section("\u5F85\u4F60\u5904\u7406", attention, true),
              active.length > 0 && section("\u8FDB\u884C\u4E2D", active),
              !pendingCount && !active.length && h(
                "div",
                { className: "gw-row gw-idle" },
                h("p", null, "\u5F53\u524D\u6CA1\u6709\u5F85\u529E\u4EFB\u52A1"),
                button("\u4EFB\u52A1\u8BB0\u5F55", () => selectTab("\u4EFB\u52A1"), "gw-link")
              ),
              h(
                "section",
                null,
                h(
                  "div",
                  { className: "gw-row" },
                  h("h3", null, "\u5173\u6CE8\u4E0E\u5206\u7EC4"),
                  button("\u5168\u90E8\u9879\u76EE", () => selectTab("\u9879\u76EE", ""), "gw-link")
                ),
                !links.length && h("p", null, "\u5728\u9879\u76EE\u4E2D\u5173\u6CE8\u5E38\u7528\u5DE5\u4F5C\u533A\u6216\u4F1A\u8BDD\uFF0C\u8FDB\u5EA6\u4F1A\u663E\u793A\u5728\u8FD9\u91CC\u3002"),
                h(
                  "div",
                  { className: "gw-grid" },
                  ...links.map(
                    (l) => h(
                      "button",
                      { key: l.key, className: "gw-glance", onClick: l.go },
                      h("b", null, l.label),
                      h(
                        "span",
                        null,
                        l.rows.length,
                        " \u4E2A\u4F1A\u8BDD \xB7 ",
                        l.rows.filter((s) => s.busy).length,
                        " \u4E2A\u8FD0\u884C\u4E2D"
                      )
                    )
                  )
                )
              )
            )
          );
        }
        function board(snap) {
          const now = Date.now();
          const hidden = snap.tasks.filter((t) => t.hideAt !== void 0 && t.hideAt <= now);
          const current = snap.tasks.filter((t) => t.hideAt === void 0 || t.hideAt > now);
          const groups = [
            {
              title: "\u6B63\u5728\u8FDB\u884C",
              items: current.filter(inProgress)
            },
            {
              title: "\u9700\u8981\u4F60\u5904\u7406",
              items: current.filter(needsAction)
            },
            { title: "\u5DF2\u7ED3\u675F", items: current.filter((t) => !inProgress(t) && !needsAction(t)) }
          ];
          const visible2 = history2 ? [{ title: "\u5DF2\u9690\u85CF", items: hidden }] : groups;
          const switchList = (v) => {
            setHistory(v);
            setExpanded("");
            setCollapsed(false);
          };
          function tile(task) {
            const session = snap.sessions.find((s) => s.id === task.sessionId);
            const workspace = snap.workspaces.find((w) => w.id === task.workspaceId);
            const time = new Date(task.updatedAt);
            const full = expanded === task.id;
            const until = task.goal?.deadline ?? task.follow?.deadline;
            const deadline = until && new Date(until);
            const showSession = !session || session.title !== task.title && session.title !== (full ? task.brief : task.summary);
            return h(
              "article",
              { key: task.id, className: "gw-task" + (full ? " gw-expanded" : "") },
              h(
                "div",
                { className: "gw-row gw-cardtop" },
                h(
                  "span",
                  { className: "gw-badge", "data-status": task.status },
                  states[task.status] ?? "\u5F85\u6838\u5BF9"
                ),
                task.canHide && button(
                  history2 ? "\u6062\u590D" : "\u9690\u85CF",
                  () => run("setHidden", { taskId: task.id, hidden: !history2 }),
                  "gw-link gw-quiet"
                )
              ),
              h(
                "button",
                {
                  type: "button",
                  className: "gw-cardtext",
                  "aria-expanded": full,
                  onClick: () => setExpanded(full ? "" : task.id)
                },
                h("span", { className: "gw-title" }, task.title),
                h(
                  "span",
                  { className: "gw-place" },
                  workspace?.name,
                  showSession && " / " + (session?.title ?? "\u4F1A\u8BDD\u4E0D\u53EF\u7528")
                ),
                !full && task.summary !== task.title && h("span", { className: "gw-summary" }, task.summary),
                (task.goal || task.follow) && h(
                  "span",
                  { className: "gw-place gw-budget" },
                  task.follow ? "\u8865\u95EE " + task.follow.count + "/" + task.questionLimit + " \u6B21" : "\u539F\u751F\u76EE\u6807",
                  deadline ? " \xB7 \u622A\u6B62 " + (full || deadline.toDateString() !== new Date(now).toDateString() ? deadline.toLocaleString("zh-CN", {
                    month: "numeric",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit"
                  }) : deadline.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })) : ""
                ),
                task.reportProgress && h(
                  "span",
                  { className: "gw-place" },
                  task.reportProgress === "waiting" ? "\u56DE\u4F20\u4E2D\uFF0C\u7B49\u5F85\u52A9\u7406\u7B54\u590D" : task.remindAt && task.remindAt > Date.now() + 6e4 ? "\u9884\u8BA1 " + new Date(task.remindAt).toLocaleString("zh-CN", {
                    month: "numeric",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit"
                  }) + " \u6C47\u62A5" : "\u7B49\u5F85\u56DE\u4F20\u7ED9\u52A9\u7406"
                ),
                h(
                  "span",
                  { className: "gw-more" },
                  full ? "\u6536\u8D77\u8BE6\u60C5" : "\u67E5\u770B\u8BE6\u60C5",
                  icon(full ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6", 13)
                )
              ),
              full && h(
                "div",
                { className: "gw-body" },
                task.reportStatus === "fallback" && h("p", null, "\u4E3B\u52A8\u6C47\u62A5\u672A\u5B8C\u6210\uFF0C\u8BF7\u67E5\u770B\u4EE5\u4E0B\u539F\u59CB\u56DE\u6267\u3002"),
                task.brief && task.brief !== task.title && h("p", null, "\u4EA4\u529E\u76EE\u6807 \xB7 ", task.brief),
                task.ai && h("p", null, "AI \u603B\u7ED3 \xB7 ", task.ai),
                task.syncError && h("p", { role: "alert" }, task.syncError),
                task.detail
              ),
              h(Controls, { live: task.live }),
              task.status === "review" && session && !session.busy && button(
                "\u5DF2\u6838\u5BF9\uFF0C\u7ED3\u675F\u8DDF\u8E2A",
                () => run("closeReview", { taskId: task.id, receipt: task.receipt }),
                "gw-link"
              ),
              h(
                "div",
                { className: "gw-row gw-cardfoot" },
                h(
                  "time",
                  { dateTime: time.toISOString(), title: time.toLocaleString("zh-CN") },
                  time.toDateString() === new Date(now).toDateString() ? time.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" }) : time.toLocaleDateString("zh-CN", { month: "numeric", day: "numeric" })
                ),
                session && button("\u8FDB\u5165\u4F1A\u8BDD", () => inspect(session.id), "gw-link")
              )
            );
          }
          return h(
            "div",
            null,
            automation(snap),
            snap.drafts.length > 0 && h(
              "section",
              { "aria-label": "\u5F85\u786E\u8BA4" },
              h("h3", null, "\u5F85\u4F60\u786E\u8BA4", h("small", null, snap.drafts.length)),
              ...snap.drafts.map((d) => {
                const send = d.kind === "task" || d.kind === "message";
                const caller = snap.sessions.find((s) => s.id === d.callerId);
                const scope = d.entry?.category === "project" ? d.entry.members.map((m) => {
                  const workspace = snap.workspaces.find((w) => w.id === m.workspaceId)?.name ?? m.workspaceId;
                  const session = snap.sessions.find((s) => s.id === m.sessionId);
                  return m.sessionId ? workspace + " / " + (session?.title || m.sessionId) : workspace;
                }).join("\u3001") : void 0;
                return h(
                  "article",
                  { className: "gw-draft", key: d.id },
                  h(
                    "h4",
                    null,
                    d.kind === "task" ? "\u4EA4\u529E\u5E76\u8DDF\u8E2A" : d.kind === "message" ? "\u5355\u6B21\u6D88\u606F" : d.title
                  ),
                  h("p", null, "\u6765\u81EA ", caller?.title || d.callerId),
                  d.kind === "schedule" ? h(
                    "p",
                    null,
                    d.edit ? { pause: "\u6682\u505C", resume: "\u6062\u590D", delete: "\u5220\u9664", update: "\u4FEE\u6539" }[d.edit.action] : "\u521B\u5EFA",
                    " \xB7 ",
                    d.when,
                    " \xB7 ",
                    d.target,
                    d.preset ? " \xB7 " + d.preset : "",
                    d.destination === "fresh" ? " \xB7 \u6BCF\u6B21\u65B0\u5EFA" : "",
                    d.edit ? "" : d.feedback === "main" ? " \xB7 \u6BCF\u6B21\u56DE\u4F20" : d.feedback === "brief" ? " \xB7 \u4EC5\u770B\u677F\u548C\u7B80\u62A5" : " \xB7 \u5F02\u5E38\u56DE\u4F20"
                  ) : d.kind === "project" ? h("p", null, "\u521B\u5EFA\u4E8E ", d.parentDir ?? snap.settings.projects?.root, "/", d.target) : h("p", null, send ? "\u53D1\u5F80 " : "\u8D44\u6599\u4F4D\u7F6E ", d.target),
                  d.entry && h(
                    "p",
                    null,
                    scope ? "\u9879\u76EE\u4EA4\u63A5 \xB7 " + scope : d.entry.category === "fact" ? "\u4E2A\u4EBA\u6863\u6848 \xB7 \u5DF2\u786E\u8BA4\u4E8B\u5B9E" : "\u4E2A\u4EBA\u6863\u6848 \xB7 \u5F85\u6838\u5B9E\u63A8\u6D4B"
                  ),
                  d.kind === "write" && d.noteId && h(
                    "details",
                    null,
                    h("summary", null, "\u67E5\u770B\u8986\u76D6\u524D\u7684\u6B63\u6587"),
                    h("div", { className: "gw-body" }, d.previous)
                  ),
                  h("div", { className: "gw-body" }, d.body || "\u4EC5\u521B\u5EFA\u7A7A\u4F1A\u8BDD"),
                  d.images?.length ? h(
                    "p",
                    null,
                    "\u968F\u9644\u56FE\u7247 " + d.images.length + " \u5F20 \xB7 " + d.images.map((image, i) => image.name || "\u56FE\u7247 " + (i + 1)).join("\u3001")
                  ) : null,
                  h(
                    "p",
                    null,
                    d.kind === "schedule" ? d.edit?.action === "delete" ? "\u5220\u9664\u8BA1\u5212\u53CA\u6295\u9012\u5386\u53F2\uFF0C\u5DF2\u5165\u961F\u7684\u6D88\u606F\u4E0D\u4F1A\u64A4\u56DE\u3002" : "\u6309 DSH \u4E3B\u673A\u65F6\u533A\u6267\u884C\u3002\u8FD0\u884C\u5C06\u4F7F\u7528\u76EE\u6807\u4F1A\u8BDD\u6743\u9650\u548C\u6A21\u578B\u989D\u5EA6\u3002" : d.kind === "project" ? "\u5C06\u65B0\u5EFA\u76EE\u5F55\u3001\u5DE5\u4F5C\u533A\u548C\u9996\u4E2A\u4F1A\u8BDD\u3002\u6709\u4EFB\u52A1\u65F6\u4F1A\u7ACB\u5373\u53D1\u9001\u5E76\u8DDF\u8E2A\u3002" : send ? "\u53EF\u80FD\u5524\u9192\u76EE\u6807\u4F1A\u8BDD\u3002\u8BF7\u6838\u5BF9\u6536\u4EF6\u4EBA\u53CA\u5185\u5BB9\uFF0C\u907F\u514D\u8F6C\u4EA4\u79C1\u4EBA\u8D44\u6599\u3002" : d.kind === "forget" ? "\u5C06\u5220\u9664\u4E0A\u8FF0\u7B14\u8BB0\uFF0C\u65E0\u6CD5\u5728\u6B64\u64A4\u9500\u3002" : "\u5C06\u4FDD\u5B58\u4E0A\u8FF0\u5185\u5BB9\uFF0C\u4F9B\u5176\u4ED6\u52A9\u7406\u4F1A\u8BDD\u67E5\u9605\u3002"
                  ),
                  h(
                    "div",
                    { className: "gw-actions" },
                    button("\u4E22\u5F03", () => run("dismiss", { draftId: d.id })),
                    button(
                      confirmLabels[d.kind],
                      () => run("submit", { draftId: d.id }),
                      d.kind === "forget" ? "gw-delete" : "gw-primary"
                    )
                  )
                );
              })
            ),
            h(
              "section",
              { "aria-label": "\u4EFB\u52A1\u770B\u677F" },
              h(
                "div",
                { className: "gw-row gw-boardhead" },
                h(
                  "h3",
                  null,
                  h(
                    "button",
                    {
                      type: "button",
                      className: "gw-collapse",
                      "aria-expanded": !collapsed,
                      onClick: () => setCollapsed(!collapsed)
                    },
                    "\u4EFB\u52A1\u770B\u677F",
                    icon(collapsed ? "M9 6l6 6-6 6" : "M6 9l6 6 6-6", 16)
                  )
                ),
                h(
                  "div",
                  { className: "gw-switch" },
                  button("\u5F53\u524D " + current.length, () => switchList(false), !history2 ? "gw-on" : ""),
                  button("\u5DF2\u9690\u85CF " + hidden.length, () => switchList(true), history2 ? "gw-on" : "")
                )
              ),
              !collapsed && visible2.filter((g) => g.items.length).map(
                (g) => h(
                  "div",
                  { className: "gw-lane", key: g.title },
                  h("h4", null, g.title, h("small", null, g.items.length)),
                  h("div", { className: "gw-grid" }, ...g.items.map(tile))
                )
              ),
              !collapsed && !visible2.some((g) => g.items.length) && h(
                "div",
                { className: "gw-blank" },
                h(
                  "h4",
                  null,
                  history2 ? "\u6682\u65E0\u9690\u85CF\u4EFB\u52A1" : hidden.length ? "\u5F53\u524D\u6CA1\u6709\u5F85\u529E\u4EFB\u52A1" : "\u8FD8\u6CA1\u6709\u8DDF\u8E2A\u4E2D\u7684\u4EFB\u52A1"
                ),
                history2 ? h("p", null, "\u9690\u85CF\u7684\u4EFB\u52A1\u53EF\u4EE5\u968F\u65F6\u6062\u590D\u3002") : hidden.length ? button("\u67E5\u770B\u9690\u85CF\u4EFB\u52A1", () => switchList(true), "gw-link") : h("p", null, "\u5728\u52A9\u7406\u4F1A\u8BDD\u91CC\u4EA4\u529E\u4E00\u4EF6\u4E8B\uFF0C\u518D\u56DE\u5230\u8FD9\u91CC\u67E5\u770B\u8FDB\u5EA6\u3002"),
                !history2 && !snap.settings.workspaces.some((w) => w.deliver) && button("\u8BBE\u7F6E\u53EF\u4EA4\u529E\u7684\u5DE5\u4F5C\u533A", () => selectTab("\u8BBE\u7F6E"), "gw-link")
              ),
              !collapsed && snap.tasks.length > 0 && h(
                "p",
                { className: "gw-hint" },
                history2 ? "\u6062\u590D\u540E\u4F1A\u4FDD\u7559\u5728\u5F53\u524D\u5217\u8868\uFF0C\u76F4\u5230\u4F60\u518D\u6B21\u9690\u85CF\u3002" : "\u5DF2\u8BFB\u7684\u4EA4\u4ED8\u7ED3\u679C\u6536\u8FDB\u300C\u5DF2\u9690\u85CF\u300D\u3002\u672A\u8BFB\u7684\u5B8C\u6210\u4EFB\u52A1" + { now: "\u7ACB\u5373\u9690\u85CF", hour: "\u4FDD\u7559 1 \u5C0F\u65F6", day: "\u4FDD\u7559 24 \u5C0F\u65F6", never: "\u59CB\u7EC8\u663E\u793A" }[snap.settings.autoHide ?? "hour"] + "\uFF0C\u53EF\u5728\u8BBE\u7F6E\u4E2D\u8C03\u6574\u3002"
              )
            )
          );
        }
        function projects(snap) {
          function pinButton(workspaceId, sessionId) {
            const pinned = snap.pins.some((p) => p.workspaceId === workspaceId && p.sessionId === sessionId);
            return button(
              (pinned ? "\u53D6\u6D88\u5173\u6CE8" : "\u5173\u6CE8") + (sessionId ? "\u4F1A\u8BDD" : "\u5DE5\u4F5C\u533A"),
              () => run("pin", { workspaceId, sessionId, pinned: !pinned }),
              "gw-link"
            );
          }
          const grants = snap.workspaces.filter((w) => snap.settings.workspaces.some((g) => g.id === w.id));
          const names = new Map(grants.map((w) => [w.id, w.name]));
          const group = snap.settings.groups?.find((g) => "group:" + g.name === projectId);
          const rows = projectRows(snap, projectId);
          const position2 = Math.min(offset, Math.max(0, Math.floor((rows.length - 1) / 10) * 10));
          const running = rows.filter((s) => s.busy).length;
          return h(
            "section",
            { "aria-label": "\u9879\u76EE\u6982\u89C8" },
            h(
              "div",
              { className: "gw-row" },
              h("h3", null, "\u9879\u76EE\u6982\u89C8"),
              h(
                "select",
                {
                  "aria-label": "\u7B5B\u9009\u5DE5\u4F5C\u533A",
                  value: projectId,
                  disabled: pending,
                  onChange: (e) => {
                    setProjectId(e.target.value);
                    setOffset(0);
                  }
                },
                h("option", { value: "" }, "\u5168\u90E8\u5DE5\u4F5C\u533A"),
                ...(snap.settings.groups ?? []).map(
                  (g) => h("option", { key: "group:" + g.name, value: "group:" + g.name }, "\u5206\u7EC4 \xB7 " + g.name)
                ),
                ...grants.map((w) => h("option", { value: w.id, key: w.id }, w.name))
              )
            ),
            h(
              "div",
              { className: "gw-row" },
              h("p", null, rows.length, " \u4E2A\u4F1A\u8BDD \xB7 ", running, " \u4E2A\u8FD0\u884C\u4E2D"),
              projectId && !group && pinButton(projectId),
              button(
                "\u7BA1\u7406\u5206\u7EC4",
                () => {
                  selectTab("\u8BBE\u7F6E");
                  requestAnimationFrame(() => container.current?.querySelector(".gw-groups")?.scrollIntoView());
                },
                "gw-link"
              )
            ),
            !rows.length && h("div", { className: "gw-blank" }, "\u6682\u65E0\u53EF\u89C1\u4F1A\u8BDD\uFF0C\u8BF7\u5728\u8BBE\u7F6E\u4E2D\u9009\u62E9\u5DE5\u4F5C\u533A\u3002"),
            ...rows.slice(position2, position2 + 10).map((s) => {
              const busy = s.busy;
              const updated = s.updatedAt;
              return h(
                "article",
                { key: s.id, className: "gw-task" },
                h(
                  "div",
                  { className: "gw-row" },
                  h("h4", null, s.title),
                  h(
                    "span",
                    { className: "gw-badge", "data-status": busy ? "running" : "" },
                    busy ? "\u8FD0\u884C\u4E2D" : "\u7A7A\u95F2"
                  )
                ),
                h("p", null, names.get(s.workspaceId), " \xB7 ", s.id.slice(-6)),
                snap.settings.workspaces.some((g) => g.id === s.workspaceId && g.read) ? h(ProjectDetail, { key: s.id + ":" + snap.revision, session: s }) : h("p", null, "\u4EC5\u72B6\u6001"),
                h(
                  "div",
                  { className: "gw-row" },
                  h(
                    "small",
                    null,
                    updated ? new Date(updated).toLocaleString("zh-CN", { dateStyle: "short", timeStyle: "short" }) : ""
                  ),
                  pinButton(s.workspaceId, s.id),
                  button("\u8FDB\u5165\u4F1A\u8BDD", () => inspect(s.id), "gw-link")
                )
              );
            }),
            h(
              "div",
              { className: "gw-actions" },
              position2 > 0 && button("\u4E0A\u4E00\u9875", () => setOffset(position2 - 10)),
              rows.length > position2 + 10 && button("\u4E0B\u4E00\u9875", () => setOffset(position2 + 10))
            )
          );
        }
        function settings(snap) {
          const defaults = snap.personalDefaults;
          const recommended = (current) => ({
            ...current,
            mode: "assistant",
            projects: current.projects ?? defaults.projects,
            sources: current.sources.length || !defaults.memory ? current.sources : [defaults.memory]
          });
          const fresh = snap.revision === 0;
          const saved = snap.settings;
          const oldProject = saved.projects?.read === false;
          const initial2 = oldProject ? { ...saved, projects: void 0 } : saved;
          const value = edit?.settings ?? (fresh ? recommended(initial2) : initial2);
          const groups = value.groups ?? [];
          const limits = value.followUp ?? followDefaults;
          const digest = value.digest ?? { time: "09:00" };
          const patrol = value.patrol;
          const quiet = value.quietHours;
          const frequency = value.briefing ?? { mode: "manual", day: 1, time: "09:00" };
          const project = value.projects;
          const change = (patch) => {
            if (patch.workspaces) setKeepSchedules(false);
            setEdit({ settings: { ...value, ...patch }, revision: edit?.revision ?? snap.revision });
            setNotice("");
          };
          const update = (i, patch) => change({
            sources: value.sources.map((row, index) => i === index ? { ...row, ...patch } : row)
          });
          const mainOptions = snap.sessions.filter((s) => s.assistant);
          const workspaceName = (id) => snap.workspaces.find((w) => w.id === id)?.name ?? id;
          const grants = snap.workspaces;
          const revokedPlans = snap.plans.filter(
            (p) => p.owned && p.status === "active" && !value.workspaces.some((w) => w.id === p.workspaceId && w.deliver && w.read)
          );
          const expired = value.workspaces.filter((w) => !grants.some((x) => x.id === w.id)).length;
          const close = () => setPicker(void 0);
          return h(
            Fragment,
            null,
            picker !== void 0 && renderFactorySlot(
              "directory.browser",
              {
                open: true,
                busy: pending,
                onCancel: close,
                onError: (message) => {
                  close();
                  setError(message);
                },
                onPicked: (path) => {
                  if (picker === "project" && project) change({ projects: { ...project, root: path } });
                  if (typeof picker === "number") update(picker, { path });
                  close();
                }
              },
              {
                fallback: h(
                  "div",
                  { className: "gw-alert" },
                  "\u5F53\u524D\u5BBF\u4E3B\u6CA1\u6709\u76EE\u5F55\u9009\u62E9\u5668\uFF0C\u8BF7\u624B\u586B\u7EDD\u5BF9\u8DEF\u5F84\u3002",
                  button("\u5173\u95ED", close)
                )
              }
            ),
            h(
              "form",
              {
                onSubmit(e) {
                  e.preventDefault();
                  if (quiet && quiet.start === quiet.end) return setNotice("\u514D\u6253\u6270\u5F00\u59CB\u548C\u7ED3\u675F\u65F6\u95F4\u4E0D\u80FD\u76F8\u540C");
                  void run("save", {
                    settings: value,
                    keepSchedules: revokedPlans.length > 0 && keepSchedules,
                    revision: edit?.revision ?? snap.revision
                  });
                }
              },
              h(
                "fieldset",
                { disabled: pending },
                expired > 0 && h("p", null, `\u4FDD\u5B58\u65F6\u5C06\u79FB\u9664 ${expired} \u4E2A\u5DF2\u5931\u6548\u5DE5\u4F5C\u533A\u7684\u6388\u6743\u3002`),
                h(
                  "div",
                  { className: "gw-block" },
                  h(
                    "div",
                    { className: "gw-row" },
                    h("h3", null, "\u6267\u884C\u65B9\u5F0F"),
                    !fresh && button("\u4F7F\u7528\u4E2A\u4EBA\u63A8\u8350", () => change(recommended(value)), "gw-link")
                  ),
                  h(
                    "p",
                    null,
                    fresh ? "\u5DF2\u9884\u586B\u4E2A\u4EBA\u63A8\u8350\uFF0C\u4FDD\u5B58\u540E\u751F\u6548\u3002" : "\u4E2A\u4EBA\u63A8\u8350\u4F1A\u5207\u6362\u5230\u52A9\u7406\u6A21\u5F0F\uFF0C\u8865\u9F50\u672A\u8BBE\u7F6E\u7684\u9879\u76EE\u548C\u8BB0\u5FC6\u76EE\u5F55\uFF0C\u4FDD\u7559\u539F\u5DE5\u4F5C\u533A\u6743\u9650\u3002"
                  ),
                  h(
                    "select",
                    {
                      "aria-label": "\u6267\u884C\u65B9\u5F0F",
                      value: value.mode ?? "confirm",
                      onChange: (e) => change({ mode: e.target.value })
                    },
                    h("option", { value: "confirm" }, "\u9010\u9879\u786E\u8BA4"),
                    h("option", { value: "assistant" }, "\u52A9\u7406\u6A21\u5F0F"),
                    h("option", { value: "unrestricted" }, "\u65E0\u9650\u5236\u6A21\u5F0F")
                  ),
                  h(
                    "p",
                    null,
                    value.mode === "unrestricted" ? "\u6388\u6743\u8303\u56F4\u5185\u7684\u6D88\u606F\u548C\u4EA4\u529E\u76F4\u63A5\u53D1\u9001\u3002\u8BF4\u300C\u53EA\u8D77\u8349\u300D\u6216\u300C\u5148\u522B\u53D1\u300D\u53EF\u7559\u7A3F\u3002\u52A9\u7406\u4E5F\u53EF\u8865\u5145\u8981\u6C42\u548C\u65B0\u5EFA\u9879\u76EE\u3002\u90E8\u7F72\u3001\u91CD\u542F\u7B49\u6307\u4EE4\u4E5F\u4F1A\u76F4\u63A5\u53D1\u9001\uFF0C\u76EE\u6807\u4F1A\u8BDD\u53EF\u80FD\u7ACB\u5373\u6267\u884C\u5E76\u6D88\u8017\u989D\u5EA6\u3002\u654F\u611F\u8BB0\u5FC6\u5199\u5165\u548C\u5220\u9664\u7B14\u8BB0\u4ECD\u9700\u786E\u8BA4\u3002DSH \u5DE5\u5177\u6743\u9650\u4FDD\u6301\u4E0D\u53D8\u3002" : value.mode === "assistant" ? "\u666E\u901A\u504F\u597D\u3001\u660E\u786E\u7684\u539F\u8BDD\u4EA4\u529E\u548C\u5DF2\u6388\u6743\u7684\u65B0\u9879\u76EE\u53EF\u76F4\u63A5\u6267\u884C\u3002\u5220\u9664\u3001\u654F\u611F\u5185\u5BB9\u6216\u76EE\u6807\u4E0D\u6E05\u65F6\u4FDD\u7559\u8349\u7A3F\u3002" : "\u65B0\u5EFA\u9879\u76EE\u3001\u5199\u8BB0\u5FC6\u3001\u53D1\u9001\u6D88\u606F\u548C\u4EA4\u529E\u90FD\u9700\u8981\u5728\u300C\u4EFB\u52A1\u300D\u9875\u786E\u8BA4\u3002"
                  ),
                  h(
                    "p",
                    null,
                    "\u79C1\u4EBA\u52A9\u7406\u4E5F\u53EF\u4F7F\u7528\u6807\u51C6\u6A21\u5F0F\u7684\u7EC8\u7AEF\u3001\u6587\u4EF6\u548C\u7F51\u7EDC\u5DE5\u5177\u3002\u8FD9\u91CC\u7684\u4EA4\u529E\u8BBE\u7F6E\u4E0D\u9650\u5236\u539F\u751F\u5DE5\u5177\uFF0C\u8BF7\u5728 DSH \u4E2D\u7BA1\u7406\u5DE5\u5177\u6743\u9650\u3002"
                  ),
                  h(
                    "label",
                    null,
                    h("input", {
                      type: "checkbox",
                      checked: !!value.parallelSessions,
                      onChange: (e) => change({ parallelSessions: e.target.checked })
                    }),
                    "\u5141\u8BB8\u540C\u4E00\u5DE5\u4F5C\u533A\u7684\u4E0D\u540C\u4F1A\u8BDD\u5E76\u884C\u6267\u884C"
                  ),
                  h(
                    "p",
                    null,
                    "\u4E0D\u540C\u5DE5\u4F5C\u533A\u53EF\u540C\u65F6\u4EA4\u529E\u3002\u5F00\u542F\u540E\uFF0C\u540C\u4E00\u76EE\u5F55\u4E0B\u7684\u4F1A\u8BDD\u4E5F\u53EF\u80FD\u540C\u65F6\u4FEE\u6539\u6587\u4EF6\uFF0C\u8BF7\u907F\u514D\u8BA9\u5B83\u4EEC\u6539\u52A8\u540C\u4E00\u6587\u4EF6\u3002"
                  )
                ),
                h(
                  "div",
                  { className: "gw-block" },
                  h("h3", null, "\u8DDF\u8FDB\u4E0E\u539F\u751F\u76EE\u6807"),
                  h(
                    "p",
                    null,
                    "\u660E\u786E\u8981\u6C42\u9A8C\u8BC1\u5374\u7F3A\u5C11\u4F9D\u636E\u65F6\uFF0C\u52A9\u7406\u53EF\u5411\u539F\u4F1A\u8BDD\u8865\u95EE\u3002\u6CA1\u6709\u65B0\u8FDB\u5C55\u5C31\u505C\u6B62\u3002\u81EA\u52A8\u8FFD\u95EE\u548C\u76EE\u6807\u7EED\u884C\u4F1A\u6D88\u8017\u6A21\u578B\u989D\u5EA6\u3002\u9010\u9879\u786E\u8BA4\u6A21\u5F0F\u4E0B\u4E0D\u81EA\u52A8\u8FFD\u95EE\u3002"
                  ),
                  h(
                    "p",
                    null,
                    "\u5355\u9879\u8BBE\u7F6E\u53EF\u5199\u5728\u6D88\u606F\u5F00\u5934\u3002\u666E\u901A\u4EA4\u529E\u7528\u300C\u3010\u9884\u7B97 15\u5206\u949F \u81EA\u52A8\u4EA4\u529E1\u6B21\u3011\u300D\uFF0C\u521B\u5EFA\u539F\u751F\u76EE\u6807\u7528\u300C\u3010\u9884\u7B97 15\u5206\u949F 3\u8F6E\u3011\u300D\u3002\u666E\u901A\u4EA4\u529E\u5230\u671F\u505C\u6B62\u8865\u95EE\uFF0C\u539F\u751F\u76EE\u6807\u5230\u671F\u6682\u505C\u3002"
                  ),
                  ...[
                    ["questions", "\u6700\u591A\u8865\u95EE\u6B21\u6570", [0, 1, 2, 3, 5, 10, 20]],
                    ["automatic", "\u81EA\u52A8\u4EA4\u529E\u4E0A\u9650", [1, 3, 5, 10, 20, 50, 0]],
                    ["minutes", "\u6BCF\u9879\u8DDF\u8FDB\u65F6\u9650", [5, 15, 30, 60, 120, 240, 480, 1440, 0]]
                  ].map(
                    ([key, label, options]) => h(
                      "label",
                      { key },
                      label,
                      h(
                        "select",
                        {
                          "aria-label": label,
                          value: limits[key],
                          onChange: (e) => change({ followUp: { ...limits, [key]: Number(e.target.value) } })
                        },
                        ...Array.from(/* @__PURE__ */ new Set([...options, limits[key]])).map(
                          (n) => h(
                            "option",
                            { key: n, value: n },
                            n ? n + (key === "minutes" ? " \u5206\u949F" : " \u6B21") : key === "questions" ? "\u5173\u95ED\u8865\u95EE" : "\u4E0D\u9650"
                          )
                        )
                      )
                    )
                  ),
                  h(
                    "p",
                    null,
                    "\u9996\u6B21\u4EA4\u529E\u4E0D\u8BA1\u6570\uFF0C\u8865\u95EE\u540C\u65F6\u5360\u7528\u4E24\u9879\u6B21\u6570\u3002\u539F\u751F Goal \u8F6E\u6B21\u7531 DSH \u5355\u72EC\u7BA1\u7406\u3002\u65F6\u9650\u4ECE\u65B0\u4EA4\u529E\u6216\u542F\u52A8\u76EE\u6807\u65F6\u8BA1\u7B97\uFF0C\u5230\u671F\u53EA\u6682\u505C\u4ECD\u5C5E\u672C\u6B21\u7684\u76EE\u6807\u3002"
                  ),
                  h("h4", null, "\u9ED8\u8BA4\u6301\u7EED\u63A8\u8FDB"),
                  h(
                    "p",
                    null,
                    "\u52FE\u9009\u540E\uFF0C\u76F4\u63A5\u4EA4\u7ED9\u5DF2\u6709\u4F1A\u8BDD\u7684\u666E\u901A\u6587\u5B57\u4EFB\u52A1\u9ED8\u8BA4\u4F7F\u7528\u539F\u751F Goal\u3002\u8BF4\u300C\u8FD9\u6B21\u53EA\u505A\u4E00\u6B21\u300D\u53EF\u4E34\u65F6\u5173\u95ED\u3002\u65B0\u4F1A\u8BDD\u3001\u56FE\u7247\u548C\u5355\u6B21\u6D88\u606F\u4ECD\u6309\u666E\u901A\u65B9\u5F0F\u6295\u9012\u3002"
                  ),
                  ...value.workspaces.filter((w) => w.read && w.deliver && grants.some((g) => g.id === w.id)).map(
                    (w) => h(
                      "label",
                      { key: w.id },
                      h("input", {
                        type: "checkbox",
                        checked: !!w.continuous,
                        "aria-label": workspaceName(w.id) + "\u9ED8\u8BA4\u6301\u7EED\u63A8\u8FDB",
                        onChange: (e) => change({
                          workspaces: value.workspaces.map(
                            (x) => x.id === w.id ? { ...x, continuous: e.target.checked } : x
                          )
                        })
                      }),
                      workspaceName(w.id)
                    )
                  )
                ),
                h(
                  "div",
                  { className: "gw-block gw-project-config" },
                  h("h3", null, "\u65B0\u5EFA\u9879\u76EE"),
                  h(
                    "p",
                    null,
                    "\u52A9\u7406\u521B\u5EFA\u7684\u5DE5\u4F5C\u533A\u81EA\u52A8\u8BBE\u4E3A\u300C\u5141\u8BB8\u7BA1\u7406\u300D\uFF0C\u53EF\u4EE5\u9605\u8BFB\u4F1A\u8BDD\u548C\u4EA4\u529E\u4EFB\u52A1\u3002\u5DF2\u6709\u76EE\u5F55\u4E0D\u4F1A\u88AB\u63A5\u7BA1\u3002"
                  ),
                  oldProject && !project && h("p", null, "\u65E7\u8BBE\u7F6E\u672A\u6388\u6743\u9605\u8BFB\uFF0C\u65B0\u5EFA\u9879\u76EE\u5DF2\u6682\u505C\u3002\u9700\u8981\u65F6\u8BF7\u91CD\u65B0\u52FE\u9009\u3002"),
                  h(
                    "label",
                    null,
                    h("input", {
                      type: "checkbox",
                      checked: !!project,
                      onChange: (e) => change({
                        projects: e.target.checked ? { ...saved.projects ?? defaults.projects, read: true } : void 0
                      })
                    }),
                    "\u5141\u8BB8\u52A9\u7406\u65B0\u5EFA\u9879\u76EE"
                  ),
                  project && h(
                    "div",
                    { className: "gw-project-fields" },
                    h(
                      "div",
                      { className: "gw-row" },
                      h("label", { htmlFor: "gw-project-root" }, "\u9ED8\u8BA4\u9879\u76EE\u76EE\u5F55"),
                      button("\u9009\u62E9\u9ED8\u8BA4\u76EE\u5F55", () => setPicker("project"), "gw-link")
                    ),
                    h(
                      "div",
                      null,
                      h("input", {
                        required: true,
                        id: "gw-project-root",
                        title: project.root,
                        value: project.root,
                        spellCheck: false,
                        placeholder: "/home/user/Projects",
                        onChange: (e) => change({ projects: { ...project, root: e.target.value } })
                      })
                    ),
                    h(
                      "label",
                      null,
                      "\u9996\u4E2A\u4F1A\u8BDD\u9884\u8BBE",
                      h(
                        "select",
                        {
                          required: true,
                          value: project.preset,
                          onChange: (e) => change({ projects: { ...project, preset: e.target.value } })
                        },
                        h("option", { value: "" }, "\u8BF7\u9009\u62E9\u9884\u8BBE"),
                        ...snap.presets.map(
                          (p) => h("option", { key: p.id, value: p.id }, p.name ? p.name + " \xB7 " + p.id : p.id)
                        )
                      )
                    ),
                    h(
                      "p",
                      null,
                      "\u6CA1\u6307\u5B9A\u4F4D\u7F6E\u65F6\u624D\u7528\u9ED8\u8BA4\u76EE\u5F55\u3002\u4FDD\u5B58\u65F6\u53EF\u81EA\u52A8\u521B\u5EFA\u63A8\u8350\u7684 DSH-Projects\u3002\u5176\u4ED6\u4F4D\u7F6E\u8BF7\u6307\u5B9A DSH \u4E3B\u673A\u5DF2\u6709\u7684\u7236\u76EE\u5F55\u3002\u65B0\u4F1A\u8BDD\u53EF\u4F7F\u7528\u9884\u8BBE\u7684\u5DE5\u5177\u548C\u6A21\u578B\u989D\u5EA6\u3002"
                    ),
                    h("p", null, "\u4F8B\u5982\u300C\u5728 /mnt/nas/\u9879\u76EE \u4E0B\u65B0\u5EFA\u9879\u76EE\u6668\u661F\uFF0C\u6574\u7406\u9700\u6C42\u6E05\u5355\u300D\u3002")
                  )
                ),
                h(
                  "div",
                  { className: "gw-block" },
                  h("h3", null, "\u4E3B\u4F1A\u8BDD"),
                  h(
                    "select",
                    {
                      "aria-label": "\u4E3B\u4F1A\u8BDD",
                      value: value.main,
                      onChange: (e) => change({ main: e.target.value })
                    },
                    h("option", { value: "" }, "\u6682\u4E0D\u6307\u5B9A"),
                    value.main && !mainOptions.some((s) => s.id === value.main) && h("option", { value: value.main, disabled: true }, "\u4F1A\u8BDD\u5DF2\u4E0D\u53EF\u7528\uFF0C\u8BF7\u91CD\u65B0\u9009\u62E9"),
                    ...mainOptions.map(
                      (s) => h(
                        "option",
                        { key: s.id, value: s.id },
                        workspaceName(s.workspaceId) + " / " + (s.title || "\u672A\u547D\u540D") + " \xB7 " + s.id.slice(-6)
                      )
                    )
                  ),
                  h(
                    "p",
                    null,
                    mainOptions.length ? "\u4ECE\u4FA7\u680F\u300C\u79C1\u4EBA\u52A9\u7406\u300D\u8FDB\u5165\u8FD9\u4E2A\u4F1A\u8BDD\u3002" : "\u5148\u7528\u300C\u79C1\u4EBA\u52A9\u7406\u300D\u9884\u8BBE\u5EFA\u7ACB\u4F1A\u8BDD\uFF0C\u518D\u56DE\u6765\u9009\u62E9\u3002"
                  )
                ),
                h(
                  "div",
                  { className: "gw-block" },
                  h(
                    "div",
                    { className: "gw-row" },
                    h("h3", null, "\u8BB0\u5FC6\u76EE\u5F55"),
                    button(
                      "\u6DFB\u52A0\u76EE\u5F55",
                      () => change({ sources: [...value.sources, { id: "", path: "", writable: false }] }),
                      "gw-link",
                      icon("M12 5v14M5 12h14", 15)
                    )
                  ),
                  h("p", null, "\u53EA\u9009\u62E9\u53EF\u63D0\u4F9B\u7ED9\u6A21\u578B\u7684 Markdown \u8D44\u6599\u3002\u4FDD\u5B58\u65F6\u81EA\u52A8\u521B\u5EFA\u7F3A\u5931\u7684\u63A8\u8350\u76EE\u5F55 DSH-Memory\u3002"),
                  !value.sources.length && !defaults.memory && h("p", null, "DSH-Memory \u5DF2\u5B58\u5728\u3002\u5982\u9700\u4F7F\u7528\uFF0C\u8BF7\u624B\u52A8\u6DFB\u52A0\u76EE\u5F55\u3002"),
                  ...value.sources.map(
                    (s, i) => h(
                      "div",
                      { key: i, className: "gw-source" },
                      h("input", {
                        "aria-label": "\u76EE\u5F55\u540D\u79F0",
                        placeholder: "\u76EE\u5F55\u540D\u79F0",
                        value: s.id,
                        required: true,
                        onChange: (e) => update(i, { id: e.target.value })
                      }),
                      h(
                        "div",
                        { className: "gw-row" },
                        h("input", {
                          "aria-label": "\u7EDD\u5BF9\u8DEF\u5F84",
                          placeholder: "/home/user/notes",
                          title: s.path,
                          value: s.path,
                          required: true,
                          spellCheck: false,
                          onChange: (e) => update(i, { path: e.target.value })
                        }),
                        button("\u9009\u62E9\u8BB0\u5FC6\u76EE\u5F55", () => setPicker(i), "gw-link")
                      ),
                      h(
                        "div",
                        { className: "gw-row" },
                        h(
                          "label",
                          null,
                          h("input", {
                            type: "checkbox",
                            checked: s.writable,
                            onChange: (e) => update(i, { writable: e.target.checked })
                          }),
                          "\u5141\u8BB8\u5199\u5165\u52A9\u7406\u7B14\u8BB0"
                        ),
                        button(
                          "\u79FB\u9664",
                          () => change({ sources: value.sources.filter((_, n) => i !== n) }),
                          "gw-link gw-danger"
                        )
                      )
                    )
                  )
                ),
                h(
                  "div",
                  { className: "gw-block gw-project-fields" },
                  h("h3", null, "\u4EFB\u52A1\u56DE\u6267"),
                  h(
                    "select",
                    {
                      "aria-label": "\u4EFB\u52A1\u53CD\u9988\u65B9\u5F0F",
                      value: value.reportMode ?? "active",
                      onChange: (e) => change({ reportMode: e.target.value })
                    },
                    h("option", { value: "active" }, "\u52A9\u7406\u4E3B\u52A8\u6C47\u62A5"),
                    h("option", { value: "digest" }, "\u5B9A\u671F\u6C47\u62A5"),
                    h("option", { value: "card" }, "\u5361\u7247\u56DE\u6267"),
                    h("option", { value: "board" }, "\u4EC5\u770B\u677F")
                  ),
                  (value.reportMode ?? "active") === "active" ? h(
                    Fragment,
                    null,
                    h(
                      "p",
                      null,
                      "\u65B0\u4EA4\u529E\u6709\u7ED3\u679C\u65F6\uFF0C\u53D1\u8D77\u52A9\u7406\u4F1A\u7528\u5F53\u524D\u6A21\u578B\u56DE\u590D\uFF0C\u989D\u5916\u6D88\u8017\u989D\u5EA6\u3002\u5FD9\u65F6\u7B49\u4E0B\u4E00\u8F6E\uFF0C\u7B54\u590D\u4F1A\u4FDD\u7559\u5728\u804A\u5929\u8BB0\u5F55\u4E2D\u3002"
                    ),
                    h(
                      "label",
                      null,
                      "\u5408\u5E76\u7B49\u5F85\u65F6\u95F4",
                      h(
                        "select",
                        {
                          "aria-label": "\u5408\u5E76\u7B49\u5F85\u65F6\u95F4",
                          value: value.reportDelay ?? 15,
                          onChange: (e) => change({ reportDelay: Number(e.target.value) })
                        },
                        ...[0, 5, 15, 30, 60, 120, 300].map(
                          (n) => h("option", { key: n, value: n }, n ? n + " \u79D2" : "\u7ACB\u5373\u6C47\u62A5")
                        )
                      )
                    ),
                    h("p", null, "\u7B49\u5F85\u671F\u95F4\u7684\u7ED3\u679C\u4E00\u8D77\u6C47\u62A5\u3002\u5931\u8D25\u6216\u9700\u8981\u4F60\u5904\u7406\u65F6\u4E0D\u7B49\u5F85\u3002")
                  ) : value.reportMode === "digest" ? h(
                    Fragment,
                    null,
                    h(
                      "label",
                      null,
                      "\u6C47\u62A5\u65E5\u671F",
                      h(
                        "select",
                        {
                          "aria-label": "\u6C47\u62A5\u65E5\u671F",
                          value: digest.day ?? "",
                          onChange: (e) => change({
                            digest: {
                              ...digest,
                              day: e.target.value === "" ? void 0 : Number(e.target.value)
                            }
                          })
                        },
                        h("option", { value: "" }, "\u6BCF\u5929"),
                        ...Array.from("\u65E5\u4E00\u4E8C\u4E09\u56DB\u4E94\u516D").map(
                          (day, i) => h("option", { key: i, value: i }, "\u6BCF\u5468" + day)
                        )
                      )
                    ),
                    h(
                      "label",
                      null,
                      "\u6C47\u62A5\u65F6\u95F4",
                      h("input", {
                        type: "time",
                        required: true,
                        "aria-label": "\u6C47\u62A5\u65F6\u95F4",
                        value: digest.time,
                        onChange: (e) => change({ digest: { ...digest, time: e.target.value } })
                      })
                    ),
                    h(
                      "p",
                      null,
                      "\u6309 DSH \u4E3B\u673A\u65F6\u95F4\u6C47\u603B\u65B0\u4EA4\u529E\u7684\u666E\u901A\u7ED3\u679C\u3002\u5F02\u5E38\u5148\u62A5\u3002\u7531\u53D1\u8D77\u52A9\u7406\u7528\u5F53\u524D\u6A21\u578B\u56DE\u590D\uFF0C\u6D88\u8017\u989D\u5EA6\u3002\u6CA1\u6709\u65B0\u7ED3\u679C\u65F6\u8DF3\u8FC7\u3002"
                    )
                  ) : value.reportMode === "board" ? h("p", null, "\u4EC5\u5728\u4EFB\u52A1\u770B\u677F\u67E5\u770B\u7ED3\u679C\u3002") : h(
                    Fragment,
                    null,
                    h(
                      "label",
                      null,
                      h("input", {
                        type: "checkbox",
                        checked: !!value.autoSummary,
                        onChange: (e) => change({ autoSummary: e.target.checked })
                      }),
                      "\u5361\u7247\u9644\u5E26 AI \u603B\u7ED3"
                    ),
                    h(
                      "p",
                      null,
                      "\u539F\u59CB\u56DE\u6267\u59CB\u7EC8\u4FDD\u7559\u3002\u5F00\u542F\u540E\u5C06\u6BCF\u9879\u53EF\u8BFB\u4EFB\u52A1\u7684\u6807\u9898\u548C\u7ED3\u679C\u6458\u8981\u4EA4\u7ED9\u9ED8\u8BA4\u6A21\u578B\uFF0C\u989D\u5916\u6D88\u8017\u989D\u5EA6\u3002"
                    )
                  )
                ),
                h(
                  "div",
                  { className: "gw-block gw-project-fields" },
                  h("h3", null, "\u4E3B\u52A8\u5DE1\u67E5"),
                  h(
                    "label",
                    null,
                    h("input", {
                      type: "checkbox",
                      checked: !!patrol,
                      onChange: (e) => change({ patrol: e.target.checked ? patrolDefaults : void 0 })
                    }),
                    "\u542F\u7528\u4E3B\u52A8\u5DE1\u67E5"
                  ),
                  h(
                    "p",
                    null,
                    "\u68C0\u67E5\u5141\u8BB8\u9605\u8BFB\u7684\u5DE5\u4F5C\u533A\uFF0C\u5305\u62EC\u65E5\u5E38\u804A\u5929\u3002\u5C06\u5019\u9009\u4E8B\u9879\u7684\u77ED\u6458\u5F55\u4EA4\u7ED9 DSH \u9ED8\u8BA4\u6A21\u578B\u5408\u5E76\u5224\u65AD\uFF0C\u4F7F\u7528\u6A21\u578B\u989D\u5EA6\u3002\u5173\u95ED\u4F1A\u79FB\u9664\u5DE1\u67E5\u8BB0\u5F55\u3002"
                  ),
                  patrol && h(
                    Fragment,
                    null,
                    h(
                      "div",
                      { className: "gw-patrol-grid" },
                      h(
                        "label",
                        null,
                        "\u5DE1\u67E5\u6C47\u603B\u65F6\u95F4",
                        h("input", {
                          type: "time",
                          value: patrol.time,
                          onChange: (e) => change({ patrol: { ...patrol, time: e.target.value } })
                        })
                      ),
                      ...[
                        ["everyDays", "\u6C47\u603B\u95F4\u9694\uFF08\u5929\uFF09"],
                        ["staleDays", "\u505C\u6EDE\u5929\u6570"],
                        ["forgottenDays", "\u8BA1\u5212\u6401\u7F6E\u5929\u6570"],
                        ["dueHours", "\u4E34\u671F\u63D0\u524D\u5C0F\u65F6\u6570"],
                        ["repeatDays", "\u91CD\u590D\u63D0\u9192\u95F4\u9694\uFF08\u5929\uFF09"]
                      ].map(
                        ([key, label]) => h(
                          "label",
                          { key },
                          label,
                          h("input", {
                            type: "number",
                            min: 1,
                            max: key === "dueHours" ? 720 : 365,
                            value: patrol[key] || "",
                            onChange: (e) => change({ patrol: { ...patrol, [key]: Number(e.target.value) } })
                          })
                        )
                      )
                    ),
                    h(
                      "p",
                      null,
                      "\u6309\u4E3B\u673A\u65F6\u95F4\u6C47\u603B\u3002\u4E34\u671F\u3001\u5F02\u5E38\u548C\u53D7\u963B\u4F1A\u4F18\u5148\u63D0\u9192\uFF0C\u6CBF\u7528\u514D\u6253\u6270\u8BBE\u7F6E\u3002\u6A21\u7CCA\u610F\u613F\u4EC5\u5217\u4E3A\u5EFA\u8BAE\uFF0C\u4E0D\u4F1A\u521B\u5EFA\u4EFB\u52A1\u3002"
                    ),
                    h(
                      "label",
                      null,
                      h("input", {
                        type: "checkbox",
                        checked: patrol.nudge,
                        onChange: (e) => change({ patrol: { ...patrol, nudge: e.target.checked } })
                      }),
                      "\u91CD\u590D\u64CD\u4F5C\u65F6\u81EA\u52A8\u50AC\u4E00\u6B21\u6C47\u62A5"
                    ),
                    h("p", null, "\u4EC5\u65E0\u9650\u5236\u6A21\u5F0F\u4E2D\u4ECD\u5728\u8FD0\u884C\u7684\u52A9\u7406\u4EA4\u529E\uFF0C\u9700\u7BA1\u7406\u6743\u9650\u3002\u4E0D\u4F1A\u81EA\u52A8\u6062\u590D\u6216\u91CD\u53D1\u4EFB\u52A1\u3002"),
                    h(
                      "details",
                      null,
                      h("summary", null, "\u6392\u9664\u5DE5\u4F5C\u533A \xB7 " + patrol.exclude.length),
                      ...snap.workspaces.filter((w) => value.workspaces.some((g) => g.id === w.id && g.read)).map(
                        (w) => h(
                          "label",
                          { key: w.id },
                          h("input", {
                            type: "checkbox",
                            checked: patrol.exclude.includes(w.id),
                            onChange: (e) => change({
                              patrol: {
                                ...patrol,
                                exclude: e.target.checked ? [...patrol.exclude, w.id] : patrol.exclude.filter((id) => id !== w.id)
                              }
                            })
                          }),
                          "\u6392\u9664 " + w.name
                        )
                      )
                    )
                  )
                ),
                h(
                  "div",
                  { className: "gw-block gw-project-fields" },
                  h("h3", null, "\u514D\u6253\u6270"),
                  h(
                    "label",
                    null,
                    h("input", {
                      type: "checkbox",
                      checked: !!quiet,
                      onChange: (e) => change({
                        quietHours: e.target.checked ? { start: "22:00", end: "07:30", failures: true, decisions: true } : void 0
                      })
                    }),
                    "\u542F\u7528\u514D\u6253\u6270"
                  ),
                  quiet && h(
                    Fragment,
                    null,
                    ...["start", "end"].map(
                      (key, i) => h(
                        "label",
                        { key },
                        i ? "\u514D\u6253\u6270\u7ED3\u675F" : "\u514D\u6253\u6270\u5F00\u59CB",
                        h("input", {
                          type: "time",
                          required: true,
                          value: quiet[key],
                          onChange: (e) => change({ quietHours: { ...quiet, [key]: e.target.value } })
                        })
                      )
                    ),
                    ...["failures", "decisions"].map(
                      (key, i) => h(
                        "label",
                        { key },
                        h("input", {
                          type: "checkbox",
                          checked: quiet[key],
                          onChange: (e) => change({ quietHours: { ...quiet, [key]: e.target.checked } })
                        }),
                        i ? "\u9700\u8981\u6211\u5904\u7406\u65F6\u4ECD\u63D0\u9192" : "\u6267\u884C\u5931\u8D25\u65F6\u4ECD\u63D0\u9192"
                      )
                    )
                  ),
                  h(
                    "p",
                    null,
                    "\u6309 DSH \u4E3B\u673A\u65F6\u95F4\u5EF6\u540E\u4E3B\u52A8\u6C47\u62A5\uFF0C\u652F\u6301\u8DE8\u5348\u591C\u3002\u7ED3\u675F\u540E\u5408\u5E76\u6C47\u62A5\u672A\u8BFB\u7ED3\u679C\u3002\u770B\u677F\u3001\u5361\u7247\u548C\u9996\u9875\u7B80\u62A5\u7167\u5E38\u66F4\u65B0\u3002"
                  )
                ),
                h(
                  "div",
                  { className: "gw-block gw-project-fields" },
                  h("h3", null, "AI \u7B80\u62A5"),
                  h(
                    "select",
                    {
                      "aria-label": "\u7B80\u62A5\u9891\u7387",
                      value: frequency.mode,
                      onChange: (e) => change({ briefing: { ...frequency, mode: e.target.value } })
                    },
                    h("option", { value: "manual" }, "\u4EC5\u624B\u52A8"),
                    h("option", { value: "changes" }, "\u4EFB\u52A1\u53D8\u5316\u540E\u5408\u5E76\u66F4\u65B0"),
                    h("option", { value: "daily" }, "\u6BCF\u5929"),
                    h("option", { value: "weekly" }, "\u6BCF\u5468")
                  ),
                  frequency.mode === "weekly" && h(
                    "select",
                    {
                      "aria-label": "\u7B80\u62A5\u661F\u671F",
                      value: frequency.day,
                      onChange: (e) => change({ briefing: { ...frequency, day: Number(e.target.value) } })
                    },
                    ...Array.from("\u65E5\u4E00\u4E8C\u4E09\u56DB\u4E94\u516D").map(
                      (d, i) => h("option", { key: i, value: i }, "\u661F\u671F" + d)
                    )
                  ),
                  ["daily", "weekly"].includes(frequency.mode) && h("input", {
                    type: "time",
                    required: true,
                    "aria-label": "\u7B80\u62A5\u65F6\u95F4",
                    value: frequency.time,
                    onChange: (e) => change({ briefing: { ...frequency, time: e.target.value } })
                  }),
                  h(
                    "p",
                    null,
                    "\u4F7F\u7528 DSH \u9ED8\u8BA4\u6A21\u578B\u548C\u989D\u5EA6\uFF0C\u4EC5\u53D1\u9001\u5DF2\u5141\u8BB8\u9605\u8BFB\u7684\u6700\u8FD1 24 \u9879\u53EF\u89C1\u4EFB\u52A1\u7684\u6807\u9898\u3001\u72B6\u6001\u548C\u8FDB\u5C55\u6458\u8981\u3002\u6309\u4E3B\u673A\u65F6\u95F4\u6BCF\u5206\u949F\u68C0\u67E5\uFF0C\u5185\u5BB9\u672A\u53D8\u65F6\u8DF3\u8FC7\u81EA\u52A8\u751F\u6210\u3002"
                  )
                ),
                h(
                  "div",
                  { className: "gw-block gw-groups" },
                  h(
                    "div",
                    { className: "gw-row" },
                    h("h3", null, "\u9879\u76EE\u5206\u7EC4"),
                    button(
                      "\u6DFB\u52A0\u5206\u7EC4",
                      () => change({ groups: [...groups, { name: "", members: [] }] }),
                      "gw-link"
                    )
                  ),
                  h("p", null, "\u53EF\u8DE8\u5DE5\u4F5C\u533A\u7EC4\u5408\u4F1A\u8BDD\u3002\u5206\u7EC4\u4E0D\u6539\u53D8\u539F\u6709\u6743\u9650\uFF0C\u4FDD\u5B58\u65F6\u79FB\u9664\u5931\u6548\u6216\u5DF2\u5173\u95ED\u6743\u9650\u7684\u6210\u5458\u3002"),
                  ...groups.map((g, i) => {
                    const update2 = (patch) => change({ groups: groups.map((row, n) => n === i ? { ...row, ...patch } : row) });
                    function member(m, name) {
                      const matches = (p) => p.workspaceId === m.workspaceId && p.sessionId === m.sessionId;
                      const checked = g.members.some(matches);
                      return h(
                        "label",
                        { key: m.sessionId || m.workspaceId },
                        h("input", {
                          type: "checkbox",
                          checked,
                          onChange: () => update2({
                            members: checked ? g.members.filter((p) => !matches(p)) : [...g.members, m]
                          })
                        }),
                        name
                      );
                    }
                    return h(
                      "article",
                      { key: i },
                      h(
                        "div",
                        { className: "gw-row" },
                        h("input", {
                          "aria-label": "\u5206\u7EC4\u540D\u79F0",
                          required: true,
                          maxLength: 60,
                          value: g.name,
                          onChange: (e) => update2({ name: e.target.value })
                        }),
                        button(
                          "\u79FB\u9664\u5206\u7EC4",
                          () => change({ groups: groups.filter((_, n) => n !== i) }),
                          "gw-link gw-danger"
                        )
                      ),
                      ...grants.filter((w) => value.workspaces.some((p) => p.id === w.id)).map(
                        (w) => h(
                          "div",
                          { key: w.id },
                          member({ workspaceId: w.id }, w.name + " \xB7 \u5168\u90E8\u4F1A\u8BDD"),
                          h(
                            "details",
                            null,
                            h("summary", null, "\u5355\u72EC\u9009\u62E9\u4F1A\u8BDD"),
                            ...snap.sessions.filter((s) => s.workspaceId === w.id && !s.assistant).map(
                              (s) => member(
                                { workspaceId: w.id, sessionId: s.id },
                                s.title + " \xB7 " + s.id.slice(-6)
                              )
                            )
                          )
                        )
                      )
                    );
                  })
                ),
                h(
                  "div",
                  { className: "gw-block" },
                  h("h3", null, "\u5B9A\u65F6\u4EFB\u52A1"),
                  h(
                    "label",
                    null,
                    "\u6BCF\u65E5\u9ED8\u8BA4\u65F6\u523B\uFF08DSH \u4E3B\u673A\u65F6\u95F4\uFF09",
                    h("input", {
                      type: "time",
                      value: value.scheduleTime ?? "",
                      onChange: (e) => change({ scheduleTime: e.target.value || void 0 })
                    })
                  ),
                  h("p", null, "\u4EC5\u7528\u4E8E\u660E\u786E\u8981\u6C42\u6BCF\u5929\u6267\u884C\u3001\u672A\u6307\u5B9A\u65F6\u523B\u7684\u65B0\u8BA1\u5212\u3002\u7559\u7A7A\u65F6\u5148\u8BE2\u95EE\u3002\u5DF2\u6709\u8BA1\u5212\u4E0D\u53D8\u3002"),
                  h(
                    "label",
                    null,
                    h("input", {
                      type: "checkbox",
                      checked: !!value.scheduleMemory,
                      onChange: (e) => change({ scheduleMemory: e.target.checked })
                    }),
                    "\u5141\u8BB8\u52A9\u7406\u521B\u5EFA\u7684\u5B9A\u65F6\u4EFB\u52A1\u67E5\u8BE2\u8BB0\u5FC6"
                  ),
                  h(
                    "p",
                    null,
                    "\u4EC5\u9650\u5141\u8BB8\u7BA1\u7406\u7684\u5DE5\u4F5C\u533A\u3002\u6267\u884C\u6A21\u578B\u53EF\u6309\u9700\u8BFB\u53D6\u4E2A\u4EBA\u786E\u8BA4\u4E8B\u5B9E\u548C\u672C\u5DE5\u4F5C\u533A\u6216\u672C\u4F1A\u8BDD\u7684\u4EA4\u63A5\u6458\u8981\u3002\u5173\u95ED\u540E\u505C\u6B62\u65B0\u67E5\u8BE2\uFF0C\u5DF2\u6709\u5BF9\u8BDD\u8BB0\u5F55\u4FDD\u7559\u3002"
                  )
                ),
                h(
                  "div",
                  { className: "gw-block" },
                  h("h3", null, "\u4EFB\u52A1\u770B\u677F"),
                  h(
                    "select",
                    {
                      "aria-label": "\u5B8C\u6210\u4EFB\u52A1\u81EA\u52A8\u9690\u85CF",
                      value: value.autoHide ?? "hour",
                      onChange: (e) => change({ autoHide: e.target.value })
                    },
                    h("option", { value: "now" }, "\u5B8C\u6210\u540E\u7ACB\u5373\u9690\u85CF"),
                    h("option", { value: "hour" }, "\u5B8C\u6210 1 \u5C0F\u65F6\u540E\u9690\u85CF"),
                    h("option", { value: "day" }, "\u5B8C\u6210 24 \u5C0F\u65F6\u540E\u9690\u85CF"),
                    h("option", { value: "never" }, "\u5B8C\u6210\u540E\u4FDD\u7559\u5728\u770B\u677F")
                  ),
                  h(
                    "p",
                    null,
                    "\u70B9\u300C\u5DF2\u8BFB\u300D\u4F1A\u6536\u8D77\u5DF2\u4EA4\u4ED8\u7684\u7ED3\u679C\u3002\u8BA1\u65F6\u4EC5\u9002\u7528\u4E8E\u672A\u8BFB\u7684\u5B8C\u6210\u4EFB\u52A1\u3002\u5931\u8D25\u3001\u7B49\u5F85\u5BA1\u6279\u548C\u65E0\u6CD5\u5F52\u5C5E\u7684\u4EFB\u52A1\u7EE7\u7EED\u663E\u793A\u3002"
                  )
                ),
                h(
                  "div",
                  { className: "gw-block" },
                  h("h3", null, "\u5DE5\u4F5C\u533A\u6743\u9650"),
                  h(
                    "p",
                    null,
                    "\u9605\u8BFB\u4F1A\u628A\u5BF9\u8BDD\u5185\u5BB9\u63D0\u4F9B\u7ED9\u5F53\u524D\u6A21\u578B\u3002\u4EA4\u529E\u53EF\u53D1\u6D88\u606F\u3001\u65B0\u5EFA\u666E\u901A\u4F1A\u8BDD\uFF0C\u53EF\u80FD\u4F7F\u7528\u76EE\u6807\u7684\u5DE5\u5177\u548C\u6A21\u578B\u989D\u5EA6\u3002"
                  ),
                  grants.length === 0 && h("p", null, "\u6682\u65E0\u5DE5\u4F5C\u533A\u3002\u8BF7\u5148\u5728 DSH \u521B\u5EFA\u5DE5\u4F5C\u533A\u3002"),
                  ...grants.map((w) => {
                    const grant = value.workspaces.find((x) => x.id === w.id);
                    const level = !grant ? "none" : !grant.read ? "legacy" : grant.deliver ? "manage" : "read";
                    const description = level === "legacy" ? grant?.deliver ? "\u53EF\u770B\u72B6\u6001\u548C\u4EA4\u529E\uFF0C\u4E0D\u80FD\u8BFB\u5386\u53F2\u5BF9\u8BDD" : "\u4EC5\u770B\u4F1A\u8BDD\u6807\u9898\u3001\u5FD9\u95F2\u548C\u66F4\u65B0\u65F6\u95F4" : permissions[level][1];
                    return h(
                      "label",
                      { key: w.id, className: "gw-row gw-grant" },
                      h(
                        "span",
                        { title: w.id },
                        w.name,
                        grants.some((other) => other.id !== w.id && other.name === w.name) && h("small", null, w.id.slice(-8)),
                        h("small", { id: "gw-grant-" + w.id }, description)
                      ),
                      h(
                        "select",
                        {
                          "aria-label": w.name + "\u6743\u9650",
                          "aria-describedby": "gw-grant-" + w.id,
                          value: level,
                          onChange: (e) => {
                            const workspaces = value.workspaces.filter((x) => x.id !== w.id);
                            if (e.target.value !== "none")
                              workspaces.push({
                                id: w.id,
                                deliver: e.target.value === "manage",
                                read: true
                              });
                            change({ workspaces });
                          }
                        },
                        level === "legacy" && h("option", { value: "legacy", hidden: true, disabled: true }, "\u6CBF\u7528\u65E7\u6388\u6743"),
                        ...Object.entries(permissions).map(
                          ([value2, [label]]) => h("option", { key: value2, value: value2 }, label)
                        )
                      )
                    );
                  })
                ),
                (edit || fresh) && h(
                  "div",
                  { className: "gw-save" },
                  revokedPlans.length > 0 && h(
                    "label",
                    null,
                    h("input", {
                      type: "checkbox",
                      checked: keepSchedules,
                      onChange: (e) => setKeepSchedules(e.target.checked)
                    }),
                    "\u64A4\u6743\u540E\u4FDD\u7559 " + revokedPlans.length + " \u4E2A\u52A9\u7406\u8BA1\u5212\u8FD0\u884C\uFF08\u9ED8\u8BA4\u6682\u505C\uFF0C\u624B\u52A8\u8BA1\u5212\u4E0D\u53D8\uFF09"
                  ),
                  snap.drafts.length > 0 && h("p", null, "\u4FDD\u5B58\u4F1A\u4FDD\u7559\u4ECD\u6709\u7BA1\u7406\u6743\u9650\u4E14\u76EE\u6807\u6709\u6548\u7684\u6D88\u606F\u548C\u4EA4\u529E\u8349\u7A3F\u3002\u5176\u4ED6\u8349\u7A3F\u4F1A\u5931\u6548\u3002"),
                  h(
                    "div",
                    { className: "gw-actions" },
                    edit && button("\u653E\u5F03\u66F4\u6539", () => {
                      setEdit(void 0);
                      setKeepSchedules(false);
                      void refresh();
                    }),
                    h("button", { type: "submit", className: "gw-primary", disabled: pending }, "\u4FDD\u5B58\u8BBE\u7F6E")
                  )
                )
              )
            )
          );
        }
        return h(
          "div",
          {
            ref: container,
            className: "gw-assist" + (embedded ? " gw-embedded" : monitor ? " gw-monitor" : ""),
            "aria-label": monitor ? "\u52A9\u7406\u76D1\u89C6\u680F" : void 0
          },
          h("style", null, css),
          h(
            "div",
            { className: chatting ? "gw-page gw-chatting" : "gw-page" },
            h(
              "div",
              { className: "gw-head" },
              !monitor && h(
                "div",
                { className: "gw-row" },
                h("h2", null, "\u79C1\u4EBA\u52A9\u7406"),
                !embedded && composer && homeId && tab === "\u9996\u9875" ? h(
                  "div",
                  { className: "gw-row gw-chat-actions" },
                  button(
                    chatting ? "\u6536\u8D77\u5BF9\u8BDD" : "\u5C55\u5F00\u5BF9\u8BDD",
                    () => {
                      setWatching(false);
                      setChatId(chatting ? "" : homeId);
                    },
                    "gw-primary"
                  ),
                  button("\u6253\u5F00\u4E3B\u4F1A\u8BDD", () => enter(homeId), "gw-link", icon("M5 19L19 5M6 5h13v13", 14))
                ) : !embedded && data && button(
                  main2 ? tab === "\u9996\u9875" ? "\u6253\u5F00\u4E3B\u4F1A\u8BDD" : "\u8FD4\u56DE\u4E3B\u4F1A\u8BDD" : "\u65B0\u5EFA\u52A9\u7406\u4F1A\u8BDD",
                  main2 ? () => enter(main2.id) : start,
                  "gw-primary",
                  icon(
                    main2 ? tab === "\u9996\u9875" ? "M5 19L19 5M6 5h13v13" : "M10 5l-7 7 7 7M3 12h18" : "M4 5h16v12H9l-5 4V5Zm4 5h8",
                    16
                  )
                )
              ),
              h(
                "div",
                { className: "gw-row gw-nav" },
                !embedded && tabs.map(
                  (name) => h(
                    "button",
                    {
                      key: name,
                      type: "button",
                      disabled: pending,
                      onClick: () => selectTab(name),
                      "aria-current": name === tab ? "page" : void 0,
                      className: name === tab ? "gw-selected" : ""
                    },
                    !monitor && name === "\u8BBE\u7F6E" && icon(
                      "M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2M19 12a7 7 0 1 1-14 0 7 7 0 1 1 14 0M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
                      16
                    ),
                    monitor && name === "\u9996\u9875" ? "\u6982\u89C8" : name
                  )
                ),
                !embedded && !monitor && edit && h("small", null, "\u5C1A\u672A\u4FDD\u5B58"),
                monitor ? h(
                  "div",
                  { className: "gw-panel-actions" },
                  (!edit || !settingsTab) && h(
                    "button",
                    {
                      type: "button",
                      title: "\u5237\u65B0",
                      "aria-label": "\u5237\u65B0",
                      disabled: pending,
                      onClick: overview ? () => activity("") : refresh
                    },
                    icon("M20 10a8 8 0 1 0-1 7M20 4v6h-6", 16)
                  ),
                  h(
                    "button",
                    {
                      type: "button",
                      title: "\u6253\u5F00\u5DE5\u4F5C\u53F0",
                      "aria-label": "\u6253\u5F00\u5DE5\u4F5C\u53F0",
                      onClick: () => {
                        monitor.close?.();
                        showPage({ ...position(), scroll: void 0 });
                      }
                    },
                    icon(
                      "M14 4h6v6M20 4L9 15M10 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-5",
                      16
                    )
                  ),
                  monitor.close && h(
                    "button",
                    { type: "button", title: "\u5173\u95ED", "aria-label": "\u5173\u95ED", onClick: monitor.close },
                    icon("M6 6L18 18M6 18L18 6", 16)
                  )
                ) : (!edit || !settingsTab) && button("\u5237\u65B0", refresh, "gw-refresh", icon("M20 10a8 8 0 1 0-1 7M20 4v6h-6", 15))
              )
            ),
            h(
              "div",
              { ref: feedback },
              error && h("div", { role: "alert", className: "gw-alert" }, error),
              h(
                "div",
                { role: "status" },
                pending ? "\u6B63\u5728\u66F4\u65B0\u2026" : !data && !earlyMain && reading ? "\u6B63\u5728\u8BFB\u53D6\u2026" : notice
              )
            ),
            overview && monitor ? h(MonitorOverview, { ...monitor, viewTask, inspect }) : !data && earlyMain && tab === "\u9996\u9875" ? h(
              "div",
              { className: "gw-home" },
              h(Composer, {
                key: earlyMain,
                id: earlyMain,
                host,
                text: "\u6709\u4EC0\u4E48\u60F3\u4EA4\u7ED9\u6211\uFF1F",
                chatting,
                setChatId
              })
            ) : data && (tab === "\u9996\u9875" ? home(data) : settingsTab ? settings(data) : projectsTab ? projects(data) : board(data))
          )
        );
      }
      const right = ctx.sidebarRight;
      const wide = window.matchMedia("(min-width: 960px)");
      let destination;
      let navigate;
      function showPage(location2) {
        if (navigate) return navigate(location2);
        destination = location2;
        ctx.layout.selectPanel(pkg);
      }
      let trip;
      function visit(target, from) {
        trip = { target, from };
        open(target);
      }
      ctx.effect(
        () => right.mounted.subscribe(() => {
          if (trip && right.mounted.getSnapshot() !== trip.target) trip = void 0;
        })
      );
      let main = "";
      let intent;
      let returnToMonitor;
      const listeners = /* @__PURE__ */ new Set();
      function subscribe(fn) {
        listeners.add(fn);
        return () => listeners.delete(fn);
      }
      function updateMain(id) {
        if (main === id) return;
        main = id;
        feed = void 0;
        listeners.forEach((fn) => fn());
      }
      function enter(id) {
        updateMain(id);
        intent = { id, drawer: false };
        open(id);
      }
      function subscribeMain(fn) {
        const offSessions = ctx.sessions.list.subscribe(fn);
        const offSpaces = ctx.workspaces.list.subscribe(fn);
        return () => {
          offSessions();
          offSpaces();
        };
      }
      function mainStatus(id) {
        const list = ctx.sessions.list.getSnapshot();
        const reg = ctx.workspaces.list.getSnapshot();
        if (list.phase !== "ready" || reg.phase !== "ready") return "loading";
        if (reg.archivedSessionIds.includes(id)) return "archived";
        if (!reg.items.some((w) => w.sessionIds.includes(id))) return "unlisted";
        const agent = list.byId[id]?.projectionValues?.agentPreset;
        if (agent === void 0) return "unlisted";
        return agent === preset ? "ready" : "mismatch";
      }
      function HomeView({ renderSlot }) {
        const home = useContext(HomeContext);
        return renderSlot("conversation.session", { view: home?.chatting ? "chat" : pkg + "-brief" });
      }
      function HomeInput({ renderFactorySlot }) {
        return renderFactorySlot(
          "conversation.content",
          { variant: "embedded", phase: "active", hero: false, onWorkspaceSelected: () => {
          } },
          { slots: { views: HomeView } }
        );
      }
      const HomeContext = createContext(null);
      function Placeholder() {
        const home = useContext(HomeContext);
        return h("span", { role: "img", "aria-label": "\u7ED9\u79C1\u4EBA\u52A9\u7406\u53D1\u6D88\u606F" }, home?.text || "\u7ED9\u79C1\u4EBA\u52A9\u7406\u53D1\u6D88\u606F");
      }
      function Composer({
        id,
        host,
        text,
        chatting,
        setChatId
      }) {
        const [ref, setRef] = useState();
        const [error, setError] = useState("");
        const status = useSyncExternalStore(subscribeMain, () => mainStatus(id));
        const [retry, setRetry] = useState(0);
        const [attachments, setAttachments] = useState(false);
        useEffect(() => {
          let live = true;
          setError("");
          if (status !== "ready") {
            if (status === "unlisted") {
              ctx.sessions.refresh().then(
                () => {
                  if (live && mainStatus(id) === "unlisted") setError("\u4E3B\u4F1A\u8BDD\u4FE1\u606F\u672A\u540C\u6B65\u3002");
                },
                (e) => {
                  if (live) setError(e.message);
                }
              );
            }
            return () => {
              live = false;
            };
          }
          const r = ctx.sessions.retain(id, { source: "gwAssistant", facets: { conversation: true } });
          const session = r.binding.session;
          const state = ctx.conversation.input.for(r.binding.ctx).state;
          let before;
          const sync = () => {
            if (!live) return;
            const input = state.getSnapshot();
            const snap = session.getSnapshot();
            setAttachments(input.attachmentIds.length > 0);
            if (input.phase === "sending" && !before) {
              before = new Set(snap.pendingSubmissions.map((p) => p.requestId));
            }
            if (!before || input.phase !== "plain") return;
            const received = snap.pendingSubmissions.some(
              (p) => !before.has(p.requestId)
            );
            before = void 0;
            if (received && !input.draft && !input.attachmentIds.length && !snap.promptError) setChatId(id);
          };
          const off = [session.subscribe(sync), state.subscribe(sync)];
          setAttachments(state.getSnapshot().attachmentIds.length > 0);
          r.ready.then(
            () => {
              if (live) setRef(r);
            },
            (e) => {
              if (live) setError(e.message);
            }
          );
          return () => {
            live = false;
            off.forEach((f) => f());
            r.release();
            setRef(void 0);
          };
        }, [id, status, retry, setChatId]);
        if (status === "archived" || status === "mismatch")
          return h(
            "p",
            { role: "alert" },
            status === "archived" ? "\u4E3B\u4F1A\u8BDD\u5DF2\u5F52\u6863\uFF0C\u8BF7\u53D6\u6D88\u5F52\u6863\u6216\u91CD\u65B0\u9009\u62E9" : "\u4E3B\u4F1A\u8BDD\u5DF2\u66F4\u6362\u9884\u8BBE\uFF0C\u8BF7\u91CD\u65B0\u9009\u62E9\u52A9\u7406\u4F1A\u8BDD"
          );
        if (error)
          return h(
            "div",
            { role: "alert" },
            error,
            h(
              "button",
              { type: "button", className: "gw-link", onClick: () => setRetry((n) => n + 1) },
              "\u91CD\u65B0\u540C\u6B65"
            )
          );
        if (status !== "ready" || !ref) return h("p", null, "\u6B63\u5728\u8FDE\u63A5\u4E3B\u4F1A\u8BDD\u2026");
        return h(
          HomeContext.Provider,
          { value: { chatting, text: chatting || attachments ? "" : text } },
          h(
            "div",
            { className: "gw-compose" },
            h(host.SessionProvider, { session: ref }, host.renderSlot("gw.assistant.composer", {}))
          )
        );
      }
      ctx.slots.inject(
        "conversation.input.placeholder",
        () => ctx.slots.register(
          {
            name: "conversation.input.placeholder",
            select: ({ sessionId }) => sessionId === main && ctx.layout.panelInfo.getSnapshot().activePanelId === pkg ? true : null
          },
          Placeholder
        )
      );
      function Entry(props) {
        const [{ initial, visit: visit2 }, setRoute] = useState(() => ({ initial: destination, visit: 0 }));
        useEffect(() => {
          destination = void 0;
          navigate = (initial2) => setRoute((prev) => ({ initial: initial2, visit: prev.visit + 1 }));
          return () => {
            navigate = void 0;
          };
        }, []);
        return initial === "chat" ? h(ChatEntry, props) : h(Page, { ...props, key: visit2, initial });
      }
      function ChatEntry(props) {
        const [id, setId] = useState();
        const [fallback, setFallback] = useState(false);
        const status = useSyncExternalStore(subscribeMain, () => id ? mainStatus(id) : "loading");
        useEffect(() => {
          let live = true;
          remote.home({}).then(
            (res) => {
              if (!live) return;
              if (res.ok && res.value) {
                updateMain(res.value);
                setId(res.value);
              } else setFallback(true);
            },
            () => {
              if (live) setFallback(true);
            }
          );
          return () => {
            live = false;
          };
        }, []);
        useEffect(() => {
          if (!id || status === "loading" || fallback) return;
          if (status !== "ready") return setFallback(true);
          open(id);
        }, [id, status, fallback]);
        if (!fallback) return h("p", { role: "status" }, "\u6B63\u5728\u6253\u5F00\u4E3B\u4F1A\u8BDD\u2026");
        return h(Page, props);
      }
      let feed;
      let failure = "";
      const useFeed = () => useSyncExternalStore(subscribe, () => feed ?? failure);
      const inProgress = (t) => !needsAction(t) && ["pending", "running", "delivered"].includes(t.status);
      const needsAction = (t) => !!t.live?.alert || t.status === "blocked" || t.status === "review" && !t.answered;
      const panelId = "gw-assistant-tasks";
      const panelStates = {
        pending: "waiting",
        delivered: "waiting",
        running: "running",
        blocked: "attention",
        failed: "failed",
        review: "attention",
        partial: "attention",
        completed: "done",
        closed: "done",
        cancelled: "canceled"
      };
      ctx.inject(
        ["sessionPanelActivities"],
        (scope) => {
          scope.effect(
            () => scope.sessionPanelActivities.register({
              id: panelId,
              order: 260,
              showOnIsland: false,
              title: () => "\u52A9\u7406\u4EA4\u529E",
              observe: (sessionId) => {
                let previous;
                let items = [];
                return {
                  subscribe,
                  getSnapshot: () => {
                    const next = feed?.callerId === sessionId ? feed : void 0;
                    if (previous !== next) {
                      previous = next;
                      items = next?.tasks.filter((t) => t.panelTarget).map((t) => ({
                        id: t.id,
                        status: t.live?.alert ? "attention" : panelStates[t.status],
                        text: t.title + " \xB7 " + t.workspace,
                        time: states[t.status],
                        action: { kind: "expand" },
                        details: {
                          title: t.title,
                          statusText: states[t.status],
                          description: [t.workspace + " / " + t.panelTarget, t.summary]
                        }
                      })) ?? [];
                    }
                    return items;
                  }
                };
              }
            })
          );
        }
      );
      function PanelTask({ itemId }) {
        const value = useFeed();
        if (typeof value === "string" || value.callerId !== right.mounted.getSnapshot()) return null;
        const task = value.tasks.find((t) => t.id === itemId && t.panelTarget);
        if (!task) return null;
        return h(
          "div",
          { className: "gw-panel-detail" },
          h("strong", null, task.title),
          h("div", null, task.workspace + " / " + task.panelTarget + " \xB7 " + states[task.status]),
          task.summary !== task.title && h("p", null, task.summary),
          task.live?.activity && h("p", null, task.live.activity),
          task.sessionId !== value.callerId && h("button", { type: "button", onClick: () => open(task.sessionId) }, "\u8FDB\u5165\u4F1A\u8BDD")
        );
      }
      const detailSlot = "conversation.session.panel.activity.item.content";
      ctx.slots.inject(detailSlot, () => ctx.slots.register({ name: detailSlot, key: panelId }, PanelTask));
      function FloatingMonitor({ sessionId, renderFactorySlot }) {
        const mounted = useSyncExternalStore(right.mounted.subscribe, right.mounted.getSnapshot);
        return useContext(HomeContext) || mounted !== sessionId ? null : h(ChatMonitor, { key: sessionId, sessionId, renderFactorySlot });
      }
      function ChatMonitor({ sessionId, renderFactorySlot }) {
        const current = useSyncExternalStore(subscribe, () => main);
        const mounted = useSyncExternalStore(right.mounted.subscribe, right.mounted.getSnapshot);
        const desktop = useSyncExternalStore(
          (fn) => {
            wide.addEventListener("change", fn);
            return () => wide.removeEventListener("change", fn);
          },
          () => wide.matches
        );
        const drawer = useRef(null);
        const value = useFeed();
        const assistant = useSyncExternalStore(subscribeMain, () => !main && mainStatus(sessionId) === "ready");
        const visible2 = mounted === sessionId;
        const active = visible2 && (!!current || assistant);
        const [expanded, setExpanded] = useState(false);
        const compact = sessionId !== current && !expanded;
        useEffect(() => {
          let stopped = false;
          remote.home({}).then((res) => {
            if (!stopped && res.ok) updateMain(res.value);
          });
          return () => {
            stopped = true;
          };
        }, [sessionId]);
        useEffect(() => {
          if (!active) return;
          if (!desktop && right.isExpanded() && right.active()?.kind === pkg) right.toggleExpanded();
          if (intent?.id === sessionId) {
            const restoreDrawer = intent.drawer;
            intent = void 0;
            if (desktop && sessionId === main) right.openTab(pkg);
            else if (restoreDrawer) {
              setExpanded(true);
              drawer.current?.showModal();
            }
          }
        }, [active, desktop, sessionId]);
        useEffect(() => {
          if (!visible2) return;
          let stopped = false, loading = false, dirty = false;
          let timer, expiry;
          const changed = () => {
            if (timer === void 0) timer = window.setTimeout(load, 650);
          };
          async function load() {
            timer = void 0;
            if (stopped || document.hidden) return;
            if (loading) {
              dirty = true;
              return;
            }
            loading = true;
            window.clearTimeout(expiry);
            try {
              const res = await remote.monitor({ compact, callerId: sessionId });
              if (stopped || main !== current) return;
              if (!res.ok) throw Error(res.error.message);
              const next = res.value;
              if (next.main !== current) return updateMain(next.main);
              feed = next;
              failure = "";
              const deadlines = next.tasks.flatMap((t) => t.hideAt ? [t.hideAt] : []);
              if (next.reports.length || next.tasks.some((t) => t.live)) deadlines.push(Date.now() + 12e3);
              if (deadlines.length)
                expiry = window.setTimeout(changed, Math.max(0, Math.min(...deadlines) - Date.now()));
            } catch (e) {
              if (stopped) return;
              feed = void 0;
              failure = e instanceof Error ? e.message : String(e);
            } finally {
              loading = false;
              if (dirty && !stopped) {
                dirty = false;
                changed();
              }
            }
            listeners.forEach((fn) => fn());
          }
          const spaces = ctx.get("workspaces").list;
          function onActivity(id) {
            if (!id || !feed || id === sessionId || feed.tasks.some((t) => t.sessionId === id) || ctx.get("sessions").list.getSnapshot().byId[id]?.projectionValues?.agentPreset === preset || feed.focus.some(
              (p) => p.sessionId ? p.sessionId === id : spaces.getSnapshot().items.some(
                (w) => w.workspaceId === p.workspaceId && w.sessionIds.includes(id)
              )
            ))
              changed();
          }
          void load();
          const unsubscribe = spaces.subscribe(changed);
          watchers.add(onActivity);
          document.addEventListener("visibilitychange", changed);
          return () => {
            stopped = true;
            unsubscribe();
            watchers.delete(onActivity);
            document.removeEventListener("visibilitychange", changed);
            window.clearTimeout(timer);
            window.clearTimeout(expiry);
            feed = void 0;
            listeners.forEach((fn) => fn());
          };
        }, [visible2, sessionId, current, compact]);
        const from = trip?.target === sessionId && mounted === sessionId ? trip.from : void 0;
        if (!active && !from) return null;
        const waiting = typeof value === "string" ? 0 : value.drafts + value.tasks.filter(needsAction).length;
        const running = typeof value === "string" ? 0 : value.tasks.filter(inProgress).length;
        const count = typeof value === "string" ? value ? "\u540C\u6B65\u5931\u8D25" : "\u2026" : [waiting && waiting + " \u5F85\u5904\u7406", running && running + " \u8FDB\u884C\u4E2D"].filter(Boolean).join(" \xB7 ") || (value.reports.length ? value.reports.length + " \u672A\u8BFB" : value.reminders.length ? value.reminders.length + " \u63D0\u9192" : "\u7A7A\u95F2");
        const useDrawer = !desktop || sessionId !== current;
        const label = from ? "\u8FD4\u56DE" + (from.monitorSession ? "\u76D1\u89C6" : from.tab) : "\u4EFB\u52A1 \xB7 " + count;
        const compactLabel = waiting && running ? "\u5F85\u529E " + waiting + " \xB7 \u5728\u529E " + running : count;
        return h(
          Fragment,
          null,
          h("style", null, css),
          h(
            "button",
            {
              type: "button",
              className: from ? "gw-return" : "gw-monitor-trigger",
              style: {
                boxShadow: "0 1px 4px #0001",
                alignSelf: "center",
                width: "fit-content",
                display: "flex",
                alignItems: "center",
                gap: 6,
                margin: 0,
                background: "var(--dsw-alias-bg-layer-1,#fff)",
                color: "inherit",
                border: "1px solid var(--dsw-alias-border-l2,#dedfe5)",
                borderRadius: 16,
                lineHeight: "20px",
                whiteSpace: "nowrap",
                fontSize: 13,
                cursor: "pointer",
                padding: "3px 9px"
              },
              "aria-label": label,
              onClick: () => {
                if (from) {
                  if (from.monitorSession) {
                    returnToMonitor = from;
                    intent = { id: from.monitorSession, drawer: true };
                    open(from.monitorSession);
                  } else showPage(from);
                } else if (useDrawer) {
                  setExpanded(true);
                  drawer.current?.showModal();
                } else if (right.isExpanded() && right.active()?.kind === pkg) right.toggleExpanded();
                else right.openTab(pkg);
              }
            },
            from ? icon("M10 5l-7 7 7 7M3 12h18", 16) : icon("M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z", 16),
            !from && !desktop && (waiting || running) ? compactLabel : label
          ),
          active && useDrawer && h(
            "dialog",
            {
              ref: drawer,
              "aria-label": "\u52A9\u7406\u76D1\u89C6",
              className: "gw-drawer",
              onClose: () => {
                if (!drawer.current?.open) setExpanded(false);
              },
              onClick: (e) => {
                if (e.target === drawer.current) drawer.current.close();
              }
            },
            expanded && h(Monitor, { sessionId, renderFactorySlot, close: () => drawer.current?.close() })
          )
        );
      }
      function Monitor({ sessionId, close, renderFactorySlot }) {
        const mounted = useSyncExternalStore(right.mounted.subscribe, right.mounted.getSnapshot);
        const current = useSyncExternalStore(subscribe, () => main);
        const initial = returnToMonitor?.monitorSession === sessionId ? returnToMonitor : void 0;
        useEffect(() => {
          if (initial && mounted === sessionId && (close || current === sessionId)) returnToMonitor = void 0;
        }, [initial, mounted, sessionId, close, current]);
        if (mounted !== sessionId) return null;
        if (sessionId !== current && !close)
          return current ? h("button", { onClick: () => showPage("chat") }, "\u8FD4\u56DE\u4E3B\u4F1A\u8BDD") : h("button", { onClick: () => showPage({ tab: "\u9996\u9875" }) }, "\u6253\u5F00\u5DE5\u4F5C\u53F0");
        return h(Page, { key: sessionId, monitor: { sessionId, close }, renderFactorySlot, initial });
      }
      function MonitorOverview({
        sessionId,
        close,
        viewTask,
        inspect
      }) {
        const data = useFeed();
        const link = (label, onClick) => h("button", { type: "button", className: "gw-link", onClick }, label);
        function content(value) {
          function tasks(rows) {
            return rows.map(
              (t) => h(
                "article",
                { key: t.id },
                h(
                  "div",
                  { className: "gw-row" },
                  h("small", null, t.workspace, " \xB7 ", t.sessionId.slice(-6)),
                  h("span", { className: "gw-badge", "data-status": t.status }, states[t.status])
                ),
                h(
                  "button",
                  { type: "button", className: "gw-peek", onClick: () => viewTask(t.id) },
                  h("strong", null, t.title),
                  t.summary !== t.title && h("span", { className: "gw-peek-summary" }, t.summary),
                  h("span", { className: "gw-more" }, "\u67E5\u770B\u8BE6\u60C5", icon("M9 6l6 6-6 6", 13))
                ),
                h(Controls, { live: t.live }),
                link("\u8FDB\u5165\u4F1A\u8BDD", () => inspect(t.sessionId))
              )
            );
          }
          const attention = value.tasks.filter(needsAction);
          const active = value.tasks.filter(inProgress);
          const ended = value.tasks.filter((t) => !needsAction(t) && !inProgress(t));
          return h(
            Fragment,
            null,
            !!value.reminders.length && h(
              "section",
              null,
              h("h3", null, "\u5DE1\u67E5\u63D0\u9192"),
              ...value.reminders.map((item) => h("p", { key: item.id }, item.type, " \xB7 ", item.summary)),
              link("\u7BA1\u7406\u63D0\u9192", () => showPage({ tab: "\u9996\u9875" }))
            ),
            (value.drafts > 0 || attention.length > 0) && h(
              "section",
              null,
              h("h3", null, "\u9700\u8981\u4F60\u5904\u7406"),
              value.drafts > 0 && link(value.drafts + " \u4EFD\u8349\u7A3F\u5F85\u786E\u8BA4", () => viewTask()),
              ...tasks(attention)
            ),
            h(
              "section",
              null,
              h("h3", null, "\u4EFB\u52A1\u52A8\u6001"),
              !active.length && !ended.length && h("p", null, "\u6682\u65E0\u5176\u4ED6\u4EFB\u52A1"),
              ...tasks(active),
              ...tasks(ended)
            ),
            h(
              "section",
              null,
              h("h3", null, "\u6211\u7684\u5173\u6CE8"),
              !value.focus.length && h("p", null, "\u5728\u300C\u9879\u76EE\u300D\u91CC\u5173\u6CE8\u5DE5\u4F5C\u533A\u6216\u666E\u901A\u4F1A\u8BDD\u3002"),
              ...value.focus.map(
                (p) => h(
                  "article",
                  { key: p.workspaceId + "/" + (p.sessionId ?? "") },
                  h(
                    "div",
                    { className: "gw-row" },
                    h(
                      "b",
                      null,
                      p.name,
                      p.combined ? " \xB7 \u5DE5\u4F5C\u533A\u548C\u4F1A\u8BDD" : p.sessionId ? " \xB7 \u4F1A\u8BDD" : " \xB7 \u5DE5\u4F5C\u533A"
                    ),
                    h(
                      "span",
                      { className: "gw-badge", "data-status": p.waiting ? "blocked" : p.busy ? "running" : "" },
                      p.waiting ? "\u7B49\u5F85\u5904\u7406" : p.sessionId ? p.busy ? "\u8FD0\u884C\u4E2D" : "\u7A7A\u95F2" : p.running + "/" + p.total + " \u8FD0\u884C\u4E2D"
                    )
                  ),
                  h("strong", null, p.title || "\u6682\u65E0\u4F1A\u8BDD"),
                  p.goal && h("p", null, "\u76EE\u6807 \xB7 ", p.goal),
                  p.update && h("p", null, "\u8FDB\u5C55 \xB7 ", p.update),
                  p.target && link("\u8FDB\u5165\u4F1A\u8BDD", () => inspect(p.target))
                )
              )
            )
          );
        }
        return h(
          "div",
          { className: "gw-overview" },
          main && sessionId !== main && link("\u4E3B\u4F1A\u8BDD", () => {
            close?.();
            open(main);
          }),
          typeof data === "string" ? h("p", null, data || "\u6B63\u5728\u8BFB\u53D6\u2026") : content(data)
        );
      }
      ctx.effect(() => ctx.sidebarRightTabs.register({ id: pkg, kind: pkg, title: () => "\u52A9\u7406\u76D1\u89C6" }));
      const seat = "sidebar.right.pane.tab";
      ctx.slots.inject(seat, () => ctx.slots.register({ name: seat, key: pkg }, Monitor));
      for (const name of ["conversation.session.header.utilities", "conversation.hero.options"]) {
        ctx.slots.inject(name, () => ctx.slots.register({ name, id: pkg, order: 55 }, FloatingMonitor));
      }
      ctx.slots.inject(
        "main",
        () => ctx.slots.register(
          {
            name: "main",
            key: pkg,
            children: { "gw.assistant.composer": { kind: "single", scope: "session" } }
          },
          Entry
        )
      );
      ctx.slots.inject(
        "gw.assistant.composer",
        () => ctx.slots.register({ name: "gw.assistant.composer" }, HomeInput)
      );
      function entrance() {
        if (location.hash === "#gw-assistant-home") showPage({ tab: "\u9996\u9875", composer: true });
        else if (location.hash === "#gw-assistant") showPage("chat");
        else return;
        history.replaceState(history.state, "", location.pathname + location.search);
      }
      ctx.effect(() => {
        window.addEventListener("hashchange", entrance);
        entrance();
        return () => window.removeEventListener("hashchange", entrance);
      });
      for (const name of ["sidebar.panellist", "settings.section.icon"]) {
        ctx.slots.inject(
          name,
          () => ctx.slots.register({ name, id: pkg, order: 24, label: () => "\u79C1\u4EBA\u52A9\u7406" }, mark)
        );
      }
      ctx.slots.inject(
        "settings.section",
        () => ctx.slots.register(
          {
            name: "settings.section",
            id: pkg,
            order: 24,
            label: () => "\u79C1\u4EBA\u52A9\u7406"
          },
          ({ renderFactorySlot }) => h(Page, { embedded: true, renderFactorySlot })
        )
      );
    }
    return {
      inject: [
        "slots",
        "conversation",
        "uiConversation",
        "remote",
        "uiWorkspace",
        "layout",
        "sessions",
        "workspaces",
        "sidebarRight",
        "sidebarRightTabs"
      ],
      apply
    };
  }
  window.__ModuleLoader__.load({ id: pkg, factory });
})();

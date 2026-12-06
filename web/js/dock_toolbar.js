/*
 * JosiaNodes · 灵动岛（底部悬浮工具条，非节点的纯前端扩展）。
 *
 * 在 ComfyUI 界面底部固定一条紧凑工具栏，左侧「J」形图标是可拖动区：
 * - 按住拖动区可水平移动灵动岛，靠近左侧栏或右侧导航时自动限位；
 * - 双击拖动区回到视口正中。
 * 工具栏四个快捷按钮：
 * - 设置：齿轮图标，点击打开 ComfyUI 设置并直接定位到 ⚡️JosiaNodes 分类
 *   （本包所有设置都在其中）。
 * - 适应视图：复用 ComfyUI 原生命令 Comfy.Canvas.FitView——选中节点时聚焦该节点，
 *   未选中时显示整张工作流的全部节点。
 * - 节点对齐：点击在灵动岛上方弹出挂靠式工具条，提供 Photoshop 式六向对齐
 *   （左 / 水平居中 / 右 / 上 / 垂直居中 / 下）与水平 / 垂直等间距分布。
 *   面板仅由该按钮展开 / 收起，展开后一直保持，点对齐项不会自动关闭。
 * - 灵感便签：点击在当前视口中央快速添加一颗 JosiaIdeaNote。
 * 开启「自动收缩」后，灵动岛平时只保留拖动区的 J 图标，鼠标移入才展开全部按钮；
 * 对齐面板打开期间临时保持完整展开，关闭面板后立即恢复收缩。
 *
 * 打开设置采用多重降级：命令系统 → 侧边栏设置按钮 → 菜单项；打开后再按
 * data-nav-id / 文本匹配点中 ⚡️JosiaNodes 导航项，避免只停在默认分类。
 * 无第三方依赖、无外部图标资源。
 */
import { app } from "../../scripts/app.js";

const NOTE_TYPE = "JosiaIdeaNote";

/* 拖动区图标：FaceFusion 官方 J 形图标（与 F:\JeekFaceFusion\facefusion.svg 一致，fill 改 currentColor） */
const GRIP_ICON = `<svg viewBox="0 0 1792 1792" aria-hidden="true"><path fill="currentColor" d="M336 0h1120q139 0 237.5 98.5T1792 336v1120q0 139-98.5 237.5T1456 1792H336q-139 0-237.5-98.5T0 1456V336Q0 197 98.5 98.5T336 0zm562 1221q-103 0-155.5-40T690 1051v-84q0-31-22-53t-53-22H466q-31 0-53 22t-22 53v48q0 58 16.5 120t55.5 127t95 115.5t144.5 83T898 1493t195.5-32.5t144.5-83t94.5-115.5t55-127t16.5-120V374q0-31-21.5-53t-52.5-22h-149q-31 0-53 22t-22 53v677q0 90-52.5 130T898 1221z"/></svg>`;
/* 设置按钮齿轮图标：线性风格，线条粗细沿用 1.8，与便签 / 适应视图 / 对齐图标统一 */
const GEAR_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const NOTE_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3.5h14a1.5 1.5 0 0 1 1.5 1.5v10.2L14.5 21H5A1.5 1.5 0 0 1 3.5 19.5V5A1.5 1.5 0 0 1 5 3.5Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M15.5 20.5V16a1 1 0 0 1 1-1h4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M7 8.5h8M7 12h8M7 15.5h5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>`;
/* 取景四角：同一条路径绕中心旋转 0/90/180/270°，尺寸完全一致，只是朝向不同。
   单一路径 + transform 避免手写四个角时长短/弧度不一致造成「扭」的观感。 */
const FIT_CORNERS = [0, 90, 180, 270]
    .map((deg) => `<path d="M3 8V5a2 2 0 0 1 2-2H8" transform="rotate(${deg} 12 12)"/>`).join("");
const CORNER_STROKE = `fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"`;
/* 适应视图：四角取景线 + 严格居中（中心 12,12）的空心矩形 */
const FIT_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><g ${CORNER_STROKE}>${FIT_CORNERS}</g><rect x="8" y="8" width="8" height="8" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>`;
/* 节点对齐入口 = 同一组取景四角 + 底对齐图形（两根不等高竖块 + 底部横条）。
   内部两块比弹出面板的下对齐图略收一点：间距近、块稍宽，整体仍以 x=12 居中。 */
const ALIGN_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><g ${CORNER_STROKE}>${FIT_CORNERS}</g><rect x="7.8" y="5.8" width="3.2" height="8.4" rx="0.7" fill="currentColor"/><rect x="13" y="8.2" width="3.2" height="6" rx="0.7" fill="currentColor"/><rect x="5.4" y="15.2" width="13.2" height="2.8" rx="1.1" fill="currentColor"/></svg>`;
/* 水平居中：轴线 + 上（短）/下（长）两块均加长的矩形，左右都严格以 x=12 居中。
   垂直居中直接把同一组图形旋转 90°，保证两者互为旋转关系。 */
const CENTER_GLYPH = `<rect x="10.7" y="2.2" width="2.6" height="19.6" rx="1.1" fill="currentColor"/><rect x="7.5" y="4.8" width="9" height="5.2" rx="0.7" fill="currentColor"/><rect x="5" y="12" width="14" height="5.2" rx="0.7" fill="currentColor"/>`;
const ALIGN_ICONS = {
    left: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="2.5" width="2.6" height="19" rx="1.1" fill="currentColor"/><rect x="7.4" y="5" width="8" height="5.2" rx="0.7" fill="currentColor"/><rect x="7.4" y="12" width="12" height="5.2" rx="0.7" fill="currentColor"/></svg>`,
    centerH: `<svg viewBox="0 0 24 24" aria-hidden="true">${CENTER_GLYPH}</svg>`,
    centerV: `<svg viewBox="0 0 24 24" aria-hidden="true"><g transform="rotate(90 12 12)">${CENTER_GLYPH}</g></svg>`,
    right: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="18.4" y="2.5" width="2.6" height="19" rx="1.1" fill="currentColor"/><rect x="8.6" y="5" width="8" height="5.2" rx="0.7" fill="currentColor"/><rect x="4.6" y="12" width="12" height="5.2" rx="0.7" fill="currentColor"/></svg>`,
    top: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="3" width="19" height="2.6" rx="1.1" fill="currentColor"/><rect x="6" y="7.4" width="5.2" height="12" rx="0.7" fill="currentColor"/><rect x="13" y="7.4" width="5.2" height="8" rx="0.7" fill="currentColor"/></svg>`,
    bottom: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="18.4" width="19" height="2.6" rx="1.1" fill="currentColor"/><rect x="6" y="4.6" width="5.2" height="11.4" rx="0.7" fill="currentColor"/><rect x="13" y="8" width="5.2" height="8" rx="0.7" fill="currentColor"/></svg>`,
    distH: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="10.7" y="2.2" width="2.6" height="19.6" rx="1.1" fill="currentColor"/><rect x="3" y="6" width="5" height="12" rx="0.7" fill="currentColor"/><rect x="16.5" y="6" width="5" height="9" rx="0.7" fill="currentColor"/></svg>`,
    distV: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.2" y="10.7" width="19.6" height="2.6" rx="1.1" fill="currentColor"/><rect x="6" y="3" width="12" height="5" rx="0.7" fill="currentColor"/><rect x="6" y="16" width="9" height="5" rx="0.7" fill="currentColor"/></svg>`,
};

let DOCK_INJECTED = false;

/* ==================== 灵动岛设置项 ==================== */
const S_ENABLED = "JosiaNodes.Dock.Enabled";
const S_REMEMBER = "JosiaNodes.Dock.RememberPosition";
const S_AUTOCOLLAPSE = "JosiaNodes.Dock.AutoCollapse";
const LS_OFFSET = "josia.dock.offset";
let dockEnabled = true, rememberPos = true, autoCollapse = false;

function readDockSetting(id, fallback) {
    try {
        if (app.ui?.settings?.getSettingValue) { const v = app.ui.settings.getSettingValue(id); if (v !== undefined) return v; }
        if (app.extensionManager?.settings?.getSettingValue) { const v = app.extensionManager.settings.getSettingValue(id); if (v !== undefined) return v; }
        if (app.settings?.getSettingValue) { const v = app.settings.getSettingValue(id); if (v !== undefined) return v; }
        if (app.settings?.get) { const v = app.settings.get(id); if (v !== undefined) return v; }
    } catch (_) {}
    return fallback;
}
function readSavedOffset() {
    if (!rememberPos) return 0;
    try { return parseFloat(localStorage.getItem(LS_OFFSET)) || 0; } catch (_) { return 0; }
}
function saveDockOffset() {
    if (!rememberPos) return;
    try { localStorage.setItem(LS_OFFSET, String(document.getElementById("josia-dock")?._jdOffset || 0)); } catch (_) {}
}
function setDockEnabled(v) {
    dockEnabled = !!v;
    const dock = document.getElementById("josia-dock");
    if (!dockEnabled) {
        if (dock) dock.style.display = "none";
        if (alignPanel) alignPanel.hidden = true;
        return;
    }
    if (!dock) { injectDock(); return; }
    dock.style.display = "";
}
function setAutoCollapse(v) {
    autoCollapse = !!v;
    const dock = document.getElementById("josia-dock");
    if (dock) {
        dock.classList.toggle("jd-autocollapsed", autoCollapse);
        dock.classList.toggle("jd-force-expand", autoCollapse && !!alignPanel && !alignPanel.hidden);
        // 切换定位模型（居中 / 固定左缘），保证 J 图标不跳位
        applyDockOffset(dock, dock._jdOffset || 0);
    }
    // 收缩时先把对齐面板收起，避免展开态遗留
    if (autoCollapse && alignPanel) toggleAlignPanel(false);
}

/* ==================== 定位到 ⚡️JosiaNodes 设置分类 ==================== */
/* 内置命令 Comfy.ShowSettingsDialog 只打开对话框、停在默认分类，不接受面板参数。
   设置对话框左侧导航项带 data-nav-id（形如 "root/⚡️JosiaNodes"），
   对话框由 Vue 异步渲染，故轮询点中该导航项，把右侧面板切到本包设置。 */
async function focusJosiaSettings() {
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline) {
        try {
            const dialog = document.querySelector('[data-testid="settings-dialog"]');
            if (dialog) {
                const navs = Array.from(dialog.querySelectorAll("[data-nav-id]"));
                const target = navs.find((n) => (n.getAttribute("data-nav-id") || "").includes("JosiaNodes"))
                    || navs.find((n) => (n.textContent || "").trim().includes("JosiaNodes"));
                if (target) {
                    target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
                    return true;
                }
            }
        } catch (_) {}
        await new Promise((r) => setTimeout(r, 60));
    }
    return false;
}

/* ==================== 打开设置（多重降级） ==================== */
async function openSettings() {
    let opened = false;
    // 1) ComfyUI 命令系统（新版：app.extensionManager.command.execute）
    try {
        const em = app.extensionManager;
        const cmd = em?.command || em?.commands;
        if (cmd && typeof cmd.execute === "function") { await cmd.execute("Comfy.ShowSettingsDialog"); opened = true; }
        else if (cmd && typeof cmd.exec === "function") { await cmd.exec("Comfy.ShowSettingsDialog"); opened = true; }
    } catch (_) {}
    // 2) 全局命令存储（前端内部 api）
    if (!opened) {
        try {
            const store = globalThis.__comfyCommandStore || globalThis.comfyCommandStore;
            if (store && typeof store.execute === "function") { store.execute("Comfy.ShowSettingsDialog"); opened = true; }
        } catch (_) {}
    }
    // 3) 模拟点击侧边栏设置按钮（按 aria-label / title / data-testid）
    if (!opened) {
        const sels = [
            '[aria-label="设置 (Ctrl + ,)"]',
            '[aria-label^="设置"]', '[title*="Settings" i]',
            '[aria-label*="Settings" i]', '[title*="设置"]',
            '[data-testid*="settings" i]', '.comfy-settings-button',
            '.sidebar-settings-button',
        ];
        for (const sel of sels) {
            try {
                const nodes = Array.from(document.querySelectorAll(sel));
                const btn = nodes.find((n) => n.offsetParent !== null);
                if (btn) { btn.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); opened = true; break; }
            } catch (_) {}
        }
    }
    // 4) 菜单里的「设置 / Settings」项
    if (!opened) {
        try {
            const items = Array.from(document.querySelectorAll('[role="menuitem"],li,button,span,div'));
            const item = items.find((n) => {
                if (n.offsetParent === null) return false;
                const t = (n.textContent || "").trim();
                return (t === "设置" || t === "Settings" || /^设置\b/.test(t)) && n.children.length <= 2;
            });
            if (item) { item.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); opened = true; }
        } catch (_) {}
    }
    if (opened) void focusJosiaSettings();
    return opened;
}

/* ==================== 适应视图（复用 ComfyUI 原生命令） ==================== */
/* 原生命令 Comfy.Canvas.FitView 的实现即 canvas.fitViewToSelectionAnimated()：
   有选中项时聚焦选中节点，无选中项时聚焦整张工作流的全部节点。
   这里直接执行命令，不自创任何缩放/居中逻辑；命令不可用时回退到同一个原生方法。 */
async function fitView() {
    try {
        const em = app.extensionManager;
        const cmd = em?.command || em?.commands;
        if (cmd && typeof cmd.execute === "function") { await cmd.execute("Comfy.Canvas.FitView"); return; }
        if (cmd && typeof cmd.exec === "function") { await cmd.exec("Comfy.Canvas.FitView"); return; }
    } catch (_) {}
    try {
        const canvas = app.canvas;
        if (canvas && typeof canvas.fitViewToSelectionAnimated === "function") {
            canvas.fitViewToSelectionAnimated();
        }
    } catch (e) {
        console.warn("[JosiaDock] 适应视图失败", e);
    }
}

/* ==================== 节点对齐（复用 litegraph 原生排列逻辑） ==================== */
/* litegraph 的 arrange 工具只提供四向边缘对齐（alignNodes）与等间距分布（distributeNodes），
   没有 Photoshop 的水平/垂直居中。这里：
   - 四向对齐直接调用画布构造器上的原生 static alignNodes（与右键菜单同一实现）；
   - 等间距分布复刻原生 distributeNodes 算法；
   - 居中按选中节点包围盒中心计算（Photoshop 语义）。
   所有位置都经 canvas.applyNodePositions 应用，保证走 ComfyUI 自己的脏标记/渲染路径。 */
function selectedGraphNodes() {
    const items = app.canvas?.selectedItems;
    if (!items) return [];
    const out = [];
    for (const it of items) {
        // LiteGraph 的 pos/size 是类数组对象，不能用 Array.isArray（会全部漏掉）
        if (it && typeof it.setPos === "function" && it.pos?.length >= 2 && it.size?.length >= 2) out.push(it);
    }
    return out;
}
function applyNodePositions(list) {
    if (!list.length) return;
    try {
        app.canvas?.applyNodePositions?.(list);
        app.canvas?.setDirty?.(true, true);
        app.graph?.setDirtyCanvas?.(true, true);
    } catch (e) { console.warn("[JosiaDock] 应用节点位置失败", e); }
}
function nodeBounds(nodes) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const n of nodes) {
        const [x, y] = n.pos, [w, h] = n.size;
        minX = Math.min(minX, x); minY = Math.min(minY, y);
        maxX = Math.max(maxX, x + w); maxY = Math.max(maxY, y + h);
    }
    return { minX, minY, maxX, maxY };
}
function alignCenterNodes(nodes, horizontal) {
    if (nodes.length < 2) return;
    const b = nodeBounds(nodes);
    const c = horizontal ? (b.minX + b.maxX) / 2 : (b.minY + b.maxY) / 2;
    applyNodePositions(nodes.map((n) => ({
        node: n,
        newPos: horizontal ? { x: c - n.size[0] / 2, y: n.pos[1] } : { x: n.pos[0], y: c - n.size[1] / 2 },
    })));
}
function distributeNodesEvenly(nodes, horizontal) {
    if (nodes.length < 2) return;
    const i = horizontal ? 0 : 1;
    let total = 0, highest = -Infinity;
    for (const n of nodes) {
        total += n.size[i];
        highest = Math.max(highest, n.pos[i] + n.size[i]);
    }
    const sorted = [...nodes].sort((a, b) => a.pos[i] - b.pos[i]);
    const gap = (highest - sorted[0].pos[i] - total) / (nodes.length - 1);
    let startAt = sorted[0].pos[i];
    const list = [];
    for (const n of sorted) {
        const p = [...n.pos];
        p[i] = startAt;
        startAt += n.size[i] + gap;
        list.push({ node: n, newPos: { x: p[0], y: p[1] } });
    }
    applyNodePositions(list);
}
function runAlignAction(key) {
    const nodes = selectedGraphNodes();
    if (nodes.length < 2) return;
    applyAlignKey(nodes, key);
    // 面板展开后一直保持，仅由对齐按钮开关；点对齐项不收起
}
function applyAlignKey(nodes, key) {
    if (key === "left" || key === "right" || key === "top" || key === "bottom") {
        try {
            const Ctor = app.canvas?.constructor;
            if (Ctor && typeof Ctor.alignNodes === "function") { Ctor.alignNodes(nodes, key); return; }
        } catch (_) {}
        // 兜底：复刻原生四向边界对齐
        const b = nodeBounds(nodes);
        const target = { left: b.minX, right: b.maxX, top: b.minY, bottom: b.maxY }[key];
        const horizontal = key === "left" || key === "right";
        const idx = horizontal ? 0 : 1;
        applyNodePositions(nodes.map((n) => {
            const p = [...n.pos];
            p[idx] = (key === "right" || key === "bottom") ? target - n.size[idx] : target;
            return { node: n, newPos: { x: p[0], y: p[1] } };
        }));
        return;
    }
    if (key === "centerH" || key === "centerV") { alignCenterNodes(nodes, key === "centerH"); return; }
    if (key === "distH" || key === "distV") { distributeNodesEvenly(nodes, key === "distH"); return; }
}

/* ==================== 快速添加灵感便签 ==================== */
function addStickyNote() {
    try {
        const canvas = app.canvas;
        if (!canvas) return;
        // 视口中心 → 图坐标
        const ds = canvas.ds || { scale: 1, offset: [0, 0] };
        const canvasEl = canvas.canvas || document.querySelector(".comfyui-canvas, canvas");
        const rect = canvasEl?.getBoundingClientRect?.() || { left: 0, top: 0, width: innerWidth, height: innerHeight };
        const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
        const gx = (cx - rect.left) / ds.scale - ds.offset[0];
        const gy = (cy - rect.top) / ds.scale - ds.offset[1];
        // 必须用 registered node type 工厂创建，才会走 onNodeCreated 挂载新便签前端；
        // 直接 new LGraphNode 会绕过注册钩子，得到带标题栏+徽章的旧样式空节点。
        let node = null;
        if (globalThis.LiteGraph?.createNode) {
            node = globalThis.LiteGraph.createNode(NOTE_TYPE);
            if (node) app.graph?.add?.(node);
        }
        if (node) {
            node.pos = [gx - 240, gy - 84];
            try { app.canvas?.selectNode?.(node); } catch (_) {}
            try { node.setSize?.([480, 168]); } catch (_) {}
            app.graph?.setDirtyCanvas?.(true, true);
        }
    } catch (e) {
        console.warn("[JosiaDock] 添加便签失败", e);
    }
}

/* ==================== 灵动岛：拖动区 ==================== */
const DOCK_EDGE_GAP = 12; // 距离左侧栏 / 右边界的最小间隙

/* 灵动岛以 left:50% + translateX 定位。offsetX 是相对正中的水平偏移（px）。
   限位把整条灵动岛夹在「左侧栏右缘 + 间隙」与「视口右缘 - 间隙」之间。 */
function clampDockOffset(dock, offsetX) {
    // 限位始终按「完整展开」的宽度算，收缩态不能用 46px 宽度放宽边界
    const w = dock._jdFullWidth || dock.getBoundingClientRect().width || dock.offsetWidth || 0;
    const center = innerWidth / 2;
    const nav = document.querySelector("nav.side-tool-bar-container, .side-tool-bar-container");
    let minLeft = DOCK_EDGE_GAP;
    if (nav && nav.offsetParent !== null) {
        const r = nav.getBoundingClientRect();
        minLeft = Math.max(minLeft, r.right + DOCK_EDGE_GAP);
    }
    // 右缘躲开画布右下角的原生导航工具条（缩放百分比 / minimap 那一条）：
    // 优先按真实 DOM 边界限位；前端版本差异找不到时写死预留 240px。
    let maxRight = innerWidth - DOCK_EDGE_GAP;
    const zoomBtn = document.querySelector('[data-testid="zoom-controls-button"]');
    const canvasToolbar = (zoomBtn && zoomBtn.offsetParent !== null && zoomBtn.closest('[role="toolbar"]'))
        || Array.from(document.querySelectorAll('[role="toolbar"]'))
            .find((t) => t.offsetParent !== null && t.querySelector('[data-testid="zoom-controls-button"]'));
    if (canvasToolbar) {
        maxRight = Math.min(maxRight, canvasToolbar.getBoundingClientRect().left - DOCK_EDGE_GAP);
    } else {
        maxRight = Math.min(maxRight, innerWidth - 240);
    }
    const minOffset = minLeft + w / 2 - center;
    const maxOffset = maxRight - w / 2 - center;
    const lo = Math.min(minOffset, maxOffset), hi = Math.max(minOffset, maxOffset);
    return Math.max(lo, Math.min(hi, offsetX));
}
function applyDockOffset(dock, offsetX) {
    dock._jdOffset = clampDockOffset(dock, offsetX);
    if (dock.classList.contains("jd-autocollapsed")) {
        /* 收缩态改用「固定左边缘」定位：left 落在完整展开时的左缘，位移只走 translateX。
           这样 max-width 从全宽缩到 46px 时，J 图标留在原位、后面的按钮向左收起，
           不会像 translateX(-50%) 那样随宽度变化把整条往右挪。 */
        dock.style.left = `${innerWidth / 2 - (dock._jdFullWidth || 0) / 2}px`;
        dock.style.transform = `translateX(${dock._jdOffset}px)`;
    } else {
        dock.style.left = "50%";
        dock.style.transform = `translateX(calc(-50% + ${dock._jdOffset}px))`;
    }
    positionAlignPanel(); // 弹出面板跟随灵动岛，尖角始终对准对齐按钮
}
function installDockDrag(dock, grip) {
    let drag = null;
    grip.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;
        e.preventDefault(); e.stopPropagation();
        drag = { pid: e.pointerId, x: e.clientX, start: dock._jdOffset || 0 };
        grip.classList.add("jd-grabbing");
        try { grip.setPointerCapture?.(e.pointerId); } catch (_) {}
    });
    grip.addEventListener("pointermove", (e) => {
        if (!drag || e.pointerId !== drag.pid) return;
        e.preventDefault();
        applyDockOffset(dock, drag.start + (e.clientX - drag.x));
    });
    const end = (e) => {
        if (!drag || e.pointerId !== drag.pid) return;
        drag = null;
        grip.classList.remove("jd-grabbing");
        saveDockOffset();
        try { grip.releasePointerCapture?.(e.pointerId); } catch (_) {}
    };
    grip.addEventListener("pointerup", end);
    grip.addEventListener("pointercancel", end);
    grip.addEventListener("dblclick", (e) => {
        e.preventDefault(); e.stopPropagation();
        applyDockOffset(dock, 0);
    });
    // 视口尺寸变化时重新限位，避免窗口缩小后灵动岛卡在屏外
    window.addEventListener("resize", () => applyDockOffset(dock, dock._jdOffset || 0));
}

/* ==================== 节点对齐弹出工具条 ==================== */
const ALIGN_TOOLS = [
    { key: "left", title: "左对齐" },
    { key: "centerH", title: "水平居中对齐" },
    { key: "right", title: "右对齐" },
    { key: "top", title: "上对齐" },
    { key: "centerV", title: "垂直居中对齐" },
    { key: "bottom", title: "下对齐" },
    { key: "distH", title: "水平等间距" },
    { key: "distV", title: "垂直等间距" },
];
let alignPanel = null, alignToggleBtn = null;

function toggleAlignPanel(show) {
    if (!alignPanel) return;
    const next = show === undefined ? alignPanel.hidden : !!show;
    alignPanel.hidden = !next;
    alignToggleBtn?.classList.toggle("jd-active", next);
    // 对齐面板展开期间临时禁用自动收缩；关闭面板后立刻恢复
    document.getElementById("josia-dock")?.classList.toggle("jd-force-expand", next);
    if (next) requestAnimationFrame(positionAlignPanel);
}

/* 面板挂靠在对齐按钮正上方，下方尖角对准按钮中心；灵动岛移动 / 窗口缩放时跟随。 */
function positionAlignPanel() {
    if (!alignPanel || !alignToggleBtn || alignPanel.hidden) return;
    const dock = document.getElementById("josia-dock");
    if (!dock) return;
    const dr = dock.getBoundingClientRect(), br = alignToggleBtn.getBoundingClientRect();
    const pw = alignPanel.offsetWidth || 320;
    const centerX = br.left + br.width / 2;
    let left = centerX - pw / 2;
    left = Math.max(12, Math.min(left, innerWidth - pw - 12));
    let arrowX = centerX - left;
    arrowX = Math.max(14, Math.min(arrowX, pw - 14));
    alignPanel.style.left = `${left}px`;
    alignPanel.style.bottom = `${Math.round(innerHeight - dr.top + 8)}px`;
    alignPanel.style.setProperty("--jd-arrow-x", `${arrowX}px`);
}

function buildAlignPanel() {
    if (alignPanel) return alignPanel;
    const panel = document.createElement("div");
    panel.id = "josia-align-panel";
    panel.hidden = true;
    panel.title = "节点对齐";
    ALIGN_TOOLS.forEach((tool, idx) => {
        if (idx === 3 || idx === 6) {
            const sep = document.createElement("span"); sep.className = "jd-sep"; panel.append(sep);
        }
        const b = document.createElement("button");
        b.className = "jd-align-btn"; b.type = "button"; b.dataset.key = tool.key; b.title = tool.title;
        b.innerHTML = ALIGN_ICONS[tool.key] + `<span class="jd-tip">${tool.title}</span>`;
        b.addEventListener("click", (e) => { e.stopPropagation(); runAlignAction(tool.key); });
        panel.append(b);
    });
    document.body.appendChild(panel);
    alignPanel = panel;
    // 面板仅由灵动岛上的对齐按钮展开 / 收起，点外部或 Esc 都不关闭
    return panel;
}

/* ==================== 构建工具条 ==================== */
function injectDock() {
    if (DOCK_INJECTED || document.getElementById("josia-dock")) return;
    DOCK_INJECTED = true;
    if (!document.getElementById("josia-dock-css")) {
        const css = document.createElement("style"); css.id = "josia-dock-css";
        css.textContent = `
            #josia-dock{position:fixed;left:50%;bottom:14px;transform:translateX(-50%);
                display:flex;align-items:center;gap:6px;padding:6px 8px;z-index:9000;
                background:rgba(24,27,34,.92);border:1px solid rgba(255,255,255,.12);
                border-radius:12px;box-shadow:0 6px 22px rgba(0,0,0,.5);
                font-family:"PingFang SC","Microsoft YaHei",Arial,sans-serif;
                backdrop-filter:blur(6px);user-select:none;}
            #josia-dock .jd-grip{display:flex;align-items:center;justify-content:center;gap:4px;height:30px;width:30px;padding:0;
                border-radius:7px;color:#cbd5e1;cursor:grab;touch-action:none;
                font-size:14px;line-height:1;white-space:nowrap;transition:background .15s;}
            #josia-dock .jd-grip:hover{background:rgba(255,255,255,.1);color:#5eead4;}
            #josia-dock .jd-grip.jd-grabbing{cursor:grabbing;background:rgba(94,234,212,.16);color:#5eead4;}
            #josia-dock .jd-grip svg{width:18px;height:18px;display:block;}
            #josia-dock .jd-body{display:flex;align-items:center;gap:6px;}
            /* 自动收缩：整块隐藏按钮区（不是靠 overflow 裁切），J 图标留在原位、
               后面的按钮向左收起，不会被裁出半截图标或残留细线。
               对齐面板打开期间临时保持展开。展开/收起动画 0.5s。 */
            #josia-dock.jd-autocollapsed{max-width:46px;transition:max-width .5s ease;}
            #josia-dock.jd-autocollapsed .jd-body{display:none;}
            #josia-dock.jd-autocollapsed:hover{max-width:600px;}
            #josia-dock.jd-autocollapsed:hover .jd-body{display:flex;}
            #josia-dock.jd-autocollapsed.jd-force-expand{max-width:600px;}
            #josia-dock.jd-autocollapsed.jd-force-expand .jd-body{display:flex;}
            #josia-dock > *{flex-shrink:0;}
            #josia-dock .jd-btn{width:30px;height:30px;padding:4px;border:1px solid transparent;
                border-radius:7px;background:transparent;color:#e8edf4;cursor:pointer;
                display:flex;align-items:center;justify-content:center;transition:background .15s,transform .1s;}
            #josia-dock .jd-btn:hover{background:rgba(255,255,255,.13);}
            #josia-dock .jd-btn:active{transform:scale(.92);}
            #josia-dock .jd-btn svg{width:100%;height:100%;display:block;}
            #josia-dock .jd-btn.jd-ff{color:#e8edf4;}
            #josia-dock .jd-btn.jd-ff:hover{color:#5eead4;}
            #josia-dock .jd-sep{width:1px;height:18px;background:rgba(255,255,255,.16);margin:0 2px;}
            #josia-dock .jd-btn{position:relative;}
            #josia-dock .jd-btn.jd-active{background:rgba(94,234,212,.16);color:#5eead4;}
            #josia-dock .jd-tip,#josia-align-panel .jd-tip{position:absolute;bottom:calc(100% + 7px);left:50%;transform:translateX(-50%);
                padding:4px 8px;border-radius:6px;background:#0f1720;color:#e8edf4;font-size:11px;
                white-space:nowrap;opacity:0;pointer-events:none;transition:opacity .15s;}
            #josia-dock .jd-btn:hover .jd-tip,#josia-align-panel .jd-align-btn:hover .jd-tip{opacity:1;}
            /* 挂靠在灵动岛上方的节点对齐工具条：同款 UI + 下方尖角指向开关按钮 */
            #josia-align-panel{position:fixed;z-index:9001;display:flex;align-items:center;gap:4px;
                padding:6px 8px;background:rgba(24,27,34,.96);border:1px solid rgba(255,255,255,.16);
                border-radius:12px;box-shadow:0 8px 26px rgba(0,0,0,.55);
                font-family:"PingFang SC","Microsoft YaHei",Arial,sans-serif;
                backdrop-filter:blur(6px);user-select:none;}
            #josia-align-panel[hidden]{display:none!important;}
            #josia-align-panel::after{content:"";position:absolute;top:100%;left:var(--jd-arrow-x,50%);
                width:10px;height:10px;margin-left:-5px;margin-top:-4px;background:rgba(24,27,34,.96);
                border-right:1px solid rgba(255,255,255,.16);border-bottom:1px solid rgba(255,255,255,.16);
                transform:rotate(45deg);}
            #josia-align-panel .jd-align-btn{width:30px;height:30px;padding:5px;border:1px solid transparent;
                border-radius:7px;background:transparent;color:#e8edf4;cursor:pointer;position:relative;
                display:flex;align-items:center;justify-content:center;transition:background .15s,transform .1s;}
            #josia-align-panel .jd-align-btn:hover{background:rgba(255,255,255,.13);}
            #josia-align-panel .jd-align-btn:active{transform:scale(.92);}
            #josia-align-panel .jd-align-btn svg{width:100%;height:100%;display:block;}
            #josia-align-panel .jd-sep{width:1px;height:18px;background:rgba(255,255,255,.16);margin:0 2px;}
        `;
        document.head.appendChild(css);
    }
    const dock = document.createElement("div"); dock.id = "josia-dock";
    dock.title = "灵动岛";

    // 拖动区：J 形图标 + 分隔线，放在最前面（自动收缩时它是唯一常驻元素）
    const grip = document.createElement("div");
    grip.className = "jd-grip"; grip.title = "拖动移动灵动岛 · 双击回到正中";
    grip.innerHTML = GRIP_ICON;
    const gripSep = document.createElement("span"); gripSep.className = "jd-sep";

    const bSettings = document.createElement("button");
    bSettings.className = "jd-btn jd-ff"; bSettings.type = "button"; bSettings.title = "打开 JosiaNodes 设置";
    bSettings.innerHTML = GEAR_ICON + '<span class="jd-tip">JosiaNodes 设置</span>';
    bSettings.addEventListener("click", async (e) => { e.stopPropagation(); await openSettings(); });

    const sep = document.createElement("span"); sep.className = "jd-sep";

    const bFit = document.createElement("button");
    bFit.className = "jd-btn"; bFit.type = "button";
    bFit.title = "适应视图到选中节点（未选中则显示全部节点）";
    bFit.innerHTML = FIT_ICON + '<span class="jd-tip">适应视图</span>';
    bFit.addEventListener("click", (e) => { e.stopPropagation(); void fitView(); });

    const bAlign = document.createElement("button");
    bAlign.className = "jd-btn"; bAlign.type = "button"; bAlign.title = "节点对齐";
    bAlign.innerHTML = ALIGN_ICON + '<span class="jd-tip">节点对齐</span>';
    bAlign.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleAlignPanel();
        requestAnimationFrame(positionAlignPanel);
    });
    alignToggleBtn = bAlign;
    buildAlignPanel();

    const bNote = document.createElement("button");
    bNote.className = "jd-btn"; bNote.type = "button"; bNote.title = "添加灵感便签";
    bNote.innerHTML = NOTE_ICON + '<span class="jd-tip">添加灵感便签</span>';
    bNote.addEventListener("click", (e) => { e.stopPropagation(); addStickyNote(); });

    // 按钮区统一包一层：收缩态整层 display:none，避免 flex 子项溢出被裁出半截图标
    const body = document.createElement("div");
    body.className = "jd-body";
    body.append(gripSep, bSettings, sep, bFit, bAlign, bNote);
    dock.append(grip, body);
    document.body.appendChild(dock);
    // 记录完整展开宽度：收缩态限位与固定左缘都按它算，J 图标才不会随宽度漂移
    dock._jdFullWidth = dock.getBoundingClientRect().width || dock.offsetWidth || 0;
    dock.classList.toggle("jd-autocollapsed", autoCollapse);
    applyDockOffset(dock, readSavedOffset());
    installDockDrag(dock, grip);
}

app.registerExtension({
    name: "josia.nodes.dock_toolbar",
    settings: [
        {
            id: S_ENABLED,
            name: "启用灵动岛",
            type: "boolean",
            defaultValue: true,
            sortOrder: 40.3,
            category: ["⚡️JosiaNodes", "灵动岛", "Enabled"],
            tooltip: "底部悬浮工具条：打开本包设置 / 适应视图 / 节点对齐 / 添加灵感便签。关闭即隐藏整条工具条。",
            onChange: (v) => setDockEnabled(v),
        },
        {
            id: S_REMEMBER,
            name: "记住灵动岛位置",
            type: "boolean",
            defaultValue: true,
            sortOrder: 40.2,
            category: ["⚡️JosiaNodes", "灵动岛", "RememberPosition"],
            tooltip: "拖动后的水平位置在下次启动时保留；关闭则每次回到画面正中。",
            onChange: (v) => {
                rememberPos = !!v;
                if (!rememberPos) {
                    try { localStorage.removeItem(LS_OFFSET); } catch (_) {}
                    applyDockOffset(document.getElementById("josia-dock"), 0);
                }
            },
        },
        {
            id: S_AUTOCOLLAPSE,
            name: "自动收缩灵动岛",
            type: "boolean",
            defaultValue: false,
            sortOrder: 40.1,
            category: ["⚡️JosiaNodes", "灵动岛", "AutoCollapse"],
            tooltip: "开启后灵动岛平时只显示拖动区的 J 图标（位置不动，后面的按钮向左收起），鼠标移入整条才展开；对齐面板打开期间保持完整展开。",
            onChange: (v) => setAutoCollapse(v),
        },
    ],
    init() {
        dockEnabled = readDockSetting(S_ENABLED, true) !== false;
        rememberPos = readDockSetting(S_REMEMBER, true) !== false;
        autoCollapse = readDockSetting(S_AUTOCOLLAPSE, false) === true;
        if (document.readyState === "loading") {
            document.addEventListener("DOMContentLoaded", () => setDockEnabled(dockEnabled), { once: true });
        } else {
            setDockEnabled(dockEnabled);
        }
    },
});

/*
 * Josia灵感便签 —— 画布上的无标题栏富文本便签。
 *
 * 两态：预览（默认，深蓝绿渐变圆角卡片 + 「双击编辑文本…」，无工具条/齿轮）；
 *       编辑（双击进入，节点上边框外浮出独立工具条，contenteditable，点外部退出落盘）。
 * - 预览态整张卡片都是"拖动区"，不选中文字（pointer 桥接给画布）。
 * - 单击选中：jn-active（可拖角改尺寸 + 齿轮）；取消选中齿轮自动消失（每帧同步）。
 * - 富文本内容/样式写入 node.properties.josia_idea_note，随工作流保存；字体仅用系统字体名，不内嵌。
 * - 插入的图片/文本框为绝对定位元素块：编辑态可拖动/等比缩放/关闭，可互相吸附对齐，允许遮挡正文。
 * - 全部自行实现，无第三方依赖、无外部资源。
 */
import { app } from "../../scripts/app.js";

const NODE_TYPE = "JosiaIdeaNote";
const UI_KEY = "josia_idea_note";
const MENU_LABEL = "Josia灵感便签";
const MIN_W = 240, MIN_H = 110, DEFAULT_W = 480, DEFAULT_H = 168;
const DEFAULT_TEXT_HTML = '<p style="margin:0">双击编辑文本…</p>';
const FONT_STACK = '"PingFang SC","Microsoft YaHei","DengXian",Arial,sans-serif';
const ARROW_BG_PAD = 104; // 背景渐变画布四周外扩量（覆盖最大箭头 96px + 余量），卡片与箭头共用同一张渐变

/* ==================== 状态 ==================== */
function defaultState() {
    return {
        html: DEFAULT_TEXT_HTML,
        fontFamily: "",
        fontSize: 22,
        fontColor: "#eef4f8",
        bgColor: "#1c3f51",          // 渐变起点色 / 纯色背景色
        bgGradientColor: "#0a2d3a",  // 渐变终点色
        gradient: true,
        gradientAngle: 135,
        bgOpacity: 100,              // 整张卡片背景层不透明度（元素级）
        showBorder: true,            // 关闭 = 无背景/无边框纯文字
        borderColor: "#5eead4",
        borderWidth: 2,
        borderOpacity: 100,
        textAlign: "left",
        lineHeight: 1,
        letterSpacing: 0,            // 字距（横距）px
        padding: 16,
        radius: 14,
        borderArrow: false,          // 边框箭头：沿四边滑动的等腰直角三角形标记
        arrowSize: 24,               // 三角形朝外高度（直角顶点到斜边的距离）
        arrowEdge: "top",            // 所在边 top/right/bottom/left
        arrowT: 0.5,                 // 沿边位置 0..1（避开圆角后的可用段）
    };
}
const cloneState = (o) => JSON.parse(JSON.stringify(o));
const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
};
function stateOf(node) {
    node.properties ??= {};
    let s = node.properties[UI_KEY];
    if (!s || typeof s !== "object") {
        s = defaultState();
        node.properties[UI_KEY] = s;
    } else {
        for (const [k, v] of Object.entries(defaultState())) if (!(k in s)) s[k] = v;
        delete s.bgImage;            // 旧字段：背景图片功能已移除
        delete s.showToolbar;        // 旧字段：编辑态工具条始终显示
    }
    return s;
}
function persist(node) {
    syncScrollMode(node);
    try { app.graph?.setDirtyCanvas?.(true, false); } catch (_) {}
}
/* 滚动条只由正文文本决定：绝对定位的元素块也会计入滚动容器的 scroll 区域，
   测量时先把块隐藏；正文未溢出时保持 overflow:hidden，块超出便签边界直接裁切，
   便于做图片/文字框出血的卡片排版。 */
function syncScrollMode(node) {
    const html = node?._jn?.html; if (!html) return;
    const blocks = Array.prototype.filter.call(html.children, (c) => c.classList?.contains("jn-block"));
    let needX = false, needY = false;
    if (blocks.length) {
        const prev = blocks.map((b) => b.style.display);
        blocks.forEach((b) => { b.style.display = "none"; });
        needY = html.scrollHeight > html.clientHeight + 1;
        needX = html.scrollWidth > html.clientWidth + 1;
        blocks.forEach((b, i) => { b.style.display = prev[i]; });
    } else {
        needY = html.scrollHeight > html.clientHeight + 1;
        needX = html.scrollWidth > html.clientWidth + 1;
    }
    const x = needX ? "auto" : "hidden", y = needY ? "auto" : "hidden";
    if (html.style.overflowX !== x) html.style.overflowX = x;
    if (html.style.overflowY !== y) html.style.overflowY = y;
}
function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

/* ==================== 富文本清洗 ==================== */
const ALLOW_TAGS = new Set([
    "P", "BR", "DIV", "SPAN", "B", "STRONG", "I", "EM", "U", "S", "STRIKE", "DEL", "INS", "MARK",
    "H1", "H2", "H3", "H4", "UL", "OL", "LI", "CODE", "PRE", "BLOCKQUOTE", "HR", "A", "FONT",
    "SUB", "SUP", "IMG", "VIDEO", "SOURCE", "FIGURE", "FIGCAPTION",
]);
const ALLOW_ATTR = new Set([
    "style", "href", "title", "target", "color", "size", "face", "class", "contenteditable",
    "src", "alt", "width", "height", "controls", "poster", "type", "rel", "data-jn-fit",
]);
function safeUrl(u) {
    const s = String(u || "").trim().replace(/[\u0000-\u001f]/g, "");
    if (/^(https?:|mailto:|\/|\.\/|#|\/\/)/i.test(s)) return s;
    if (/^data:(image|video)\/[a-z0-9.+-]+;base64,/i.test(s)) return s;
    return "#";
}
function cleanStyle(css) {
    return String(css || "").split(";").map((p) => p.trim()).filter((p) => {
        if (!p) return false;
        if (/url\s*\(|expression\s*\(|javascript\s*:|@import|-moz-binding/i.test(p)) return false;
        return /^\s*(color|background-color|font-size|font-weight|font-style|font-family|text-decoration|text-decoration-line|text-align|text-align-last|vertical-align|letter-spacing|padding|margin|margin-left|margin-top|margin-right|margin-bottom|border|border-radius|display|position|left|top|right|bottom|width|height|max-width|max-height|min-width|min-height|line-height|white-space|object-fit|opacity)\s*:/i.test(p);
    }).join("; ");
}
function sanitizeHTML(html) {
    if (typeof html !== "string") return "";
    const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
    const root = doc.body.firstChild || doc.createElement("div");
    const walk = (node) => {
        for (const child of Array.from(node.childNodes)) {
            if (child.nodeType === 1) {
                const tag = child.tagName.toUpperCase();
                if (!ALLOW_TAGS.has(tag)) { child.replaceWith(...child.childNodes); continue; }
                for (const a of Array.from(child.attributes)) {
                    if (!ALLOW_ATTR.has(a.name)) { child.removeAttribute(a.name); continue; }
                    if (a.name === "style") {
                        const c = cleanStyle(a.value);
                        if (c) child.setAttribute("style", c); else child.removeAttribute("style");
                    } else if (a.name === "href" || a.name === "src") {
                        child.setAttribute(a.name, safeUrl(a.value));
                    } else if (a.name === "target") {
                        child.setAttribute("target", "_blank");
                    } else if (a.name === "contenteditable") {
                        child.setAttribute("contenteditable", a.value === "false" ? "false" : "true");
                    }
                }
                if (tag === "A") { child.setAttribute("target", "_blank"); child.setAttribute("rel", "noopener noreferrer"); }
                walk(child);
            } else if (child.nodeType === 8) {
                child.remove();
            }
        }
    };
    walk(root);
    return root.innerHTML;
}

/* 元素块放在独立覆盖层，与可编辑正文彻底分离：删空行 / 全选 / 粘贴都只作用于正文，
   不再把块当作文本流里的节点吞掉。持久化仍写进同一个 s.html（块拼在正文末尾），
   与旧工作流格式兼容；渲染时把块提取回覆盖层，正文里永远不出现块节点。 */
function collectHTML(node) {
    const st = node?._jn;
    if (!st?.html) return "";
    const body = sanitizeHTML(st.html.innerHTML);
    const blocks = st.blocksLayer ? sanitizeHTML(st.blocksLayer.innerHTML) : "";
    return body + blocks;
}
function hydrateContent(node) {
    const st = node?._jn; if (!st?.html || !st?.blocksLayer) return;
    const holder = document.createElement("div");
    holder.innerHTML = sanitizeHTML(stateOf(node).html || "");
    const blocks = Array.prototype.slice.call(holder.querySelectorAll(".jn-block"));
    st.blocksLayer.innerHTML = "";
    blocks.forEach((b) => { b.remove(); st.blocksLayer.appendChild(b); });
    flattenBlocks(st.blocksLayer, false);
    st.html.innerHTML = holder.innerHTML;   // 必须在块移出之后，否则正文里会残留块副本
    const normalized = collectHTML(node);
    if (normalized !== stateOf(node).html) stateOf(node).html = normalized;
    cleanLoadedHTML(node, st.html);
}

/* 元素块只在便签正文这一层有效。复制「全选」会把 jn-block 结构一起带走，
   粘进文本框后就成了嵌套块：跟随父块移动、按钮被吞。这里把块还原成普通文字内容。
   all=true：粘贴进来的整段 HTML 全部还原；all=false：只展平历史脏数据里的嵌套块。 */
function unwrapNode(n) {
    const frag = n.ownerDocument.createDocumentFragment();
    while (n.firstChild) frag.appendChild(n.firstChild);
    n.replaceWith(frag);
}
function stripPosition(root) {
    root.querySelectorAll("[style]").forEach((x) => {
        const css = String(x.getAttribute("style") || "").split(";").map((p) => p.trim()).filter((p) => {
            if (!p) return false;
            return !/^\s*(position|left|top|right|bottom|z-index|width|height|max-width|max-height|min-width|min-height)\s*:/i.test(p);
        }).join("; ");
        if (css) x.setAttribute("style", css); else x.removeAttribute("style");
    });
}
/* 粘贴进来的文字只保留字形样式，背景一律剥掉：外部复制常带着黑/深色 background，
   粘到便签里就成了擦不掉的色块。文字背景高亮色由工具条的「文字背景色」主动设置，
   不走粘贴路径，因此不受影响。 */
function stripPastedBackground(root) {
    const strip = (x) => {
        const css = String(x.getAttribute("style") || "").split(";").map((p) => p.trim()).filter((p) => {
            if (!p) return false;
            return !/^\s*(background|background-color)\s*:/i.test(p);
        }).join("; ");
        if (css) x.setAttribute("style", css); else x.removeAttribute("style");
    };
    if (root.nodeType === 1 && root.hasAttribute?.("style")) strip(root);
    root.querySelectorAll?.("[style]").forEach(strip);
    // <font color=...> 只影响字色，保留；背景只能通过 style 携带，上面已清干净
}
function flattenBlocks(node, all) {
    for (let i = 0; i < 6; i++) {
        const list = all ? node.querySelectorAll(".jn-block, .jn-tbox")
                         : node.querySelectorAll(".jn-tbox .jn-block, .jn-block .jn-block");
        if (!list.length) break;
        list.forEach((b) => {
            stripPosition(b);
            b.querySelectorAll(":scope > .jn-b-close, :scope > .jn-b-resize, :scope > .jn-guide").forEach((x) => x.remove());
            b.querySelectorAll(".jn-tbox").forEach((t) => { stripPosition(t); unwrapNode(t); });
            unwrapNode(b);
        });
    }
    if (all) node.querySelectorAll(".jn-b-close,.jn-b-resize,.jn-guide").forEach((x) => x.remove());
}

/* ==================== 样式 ==================== */
let STYLE_ADDED = false;
function addStyles() {
    if (STYLE_ADDED && document.getElementById("jn-style")) return;
    STYLE_ADDED = true;
    if (document.getElementById("jn-style")) return;
    const st = document.createElement("style"); st.id = "jn-style";
    st.textContent = `
        /* 全局 [hidden]：工具条/面板挂在 body 上，必须全局兜底，否则 display:flex 覆盖隐藏 */
        [hidden]{display:none!important;}
        .jn-root{position:relative;box-sizing:border-box;width:100%;height:100%;font-family:${FONT_STACK};user-select:none;}
        .jn-card{position:absolute;inset:0;display:flex;flex-direction:column;box-sizing:border-box;
            border-radius:var(--jn-radius);overflow:hidden;
            box-shadow:0 4px 18px rgba(0,0,0,.45);transition:box-shadow .15s;}
        .jn-active .jn-card{box-shadow:0 6px 24px rgba(0,0,0,.6);}
        /* 独立背景层：不透明度作用于整层（真实透出下方画布），不影响文字 */
        .jn-bg{position:absolute;inset:0;pointer-events:none;background-size:cover;background-position:center;}
        /* 无背景纯文字态 */
        .jn-plain .jn-bg{display:none!important;}
        .jn-plain .jn-card{box-shadow:none!important;border:0!important;border-radius:0!important;}
        .jn-toolbar{position:fixed;z-index:100011;display:flex;flex-wrap:nowrap;gap:2px;align-items:center;
            padding:5px 7px;background:rgba(10,18,26,.97);border:1px solid rgba(94,234,212,.45);border-radius:8px;
            box-shadow:0 8px 24px rgba(0,0,0,.6);max-width:calc(100vw - 16px);overflow-x:auto;overflow-y:hidden;
            pointer-events:auto;flex-shrink:0;user-select:none;white-space:nowrap;}
        .jn-toolbar button,.jn-tb-sel{pointer-events:auto;border:1px solid transparent;background:transparent;
            color:#d7dee7;border-radius:4px;min-width:24px;height:24px;padding:0 4px;cursor:pointer;
            font:12px/1 ${FONT_STACK};display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;}
        .jn-toolbar button svg{width:16px;height:16px;display:block;}
        .jn-toolbar button:hover{background:rgba(255,255,255,.14);color:#fff;}
        .jn-toolbar button.on{background:#14b8a6;color:#06231f;}
        .jn-tb-sep{width:1px;height:14px;background:rgba(255,255,255,.18);margin:0 2px;flex-shrink:0;}
        .jn-tb-sel{background:#111c24;border:1px solid rgba(255,255,255,.18);padding:0 2px;font-size:11px;cursor:pointer;}
        .jn-tb-sel option{background:#111c24;color:#e6e9ee;}
        .jn-tb-input{pointer-events:auto;background:#111c24;border:1px solid rgba(255,255,255,.18);border-radius:4px;color:#e6e9ee;
            width:46px;height:24px;padding:0 3px;font:12px/1 ${FONT_STACK};text-align:center;cursor:text;
            -moz-appearance:textfield;appearance:textfield;}
        .jn-tb-input::-webkit-inner-spin-button,.jn-tb-input::-webkit-outer-spin-button{-webkit-appearance:none;margin:0;}
        .jn-tb-input:focus{outline:1px solid #14b8a6;border-color:#14b8a6;}
        .jn-fs-step{min-width:18px!important;padding:0 2px!important;font-size:14px!important;font-weight:700;}
        .jn-html{position:absolute;inset:0;min-height:0;overflow:hidden;overscroll-behavior:contain;box-sizing:border-box;
            outline:none;overflow-wrap:anywhere;word-break:break-word;user-select:none;cursor:default;
            color:var(--jn-fg);font-family:var(--jn-font);font-size:calc(var(--jn-fs) * 1px);
            line-height:var(--jn-lh);letter-spacing:var(--jn-ls);text-align:var(--jn-align);padding:var(--jn-pad);}
        /* 元素块独立覆盖层：与可编辑正文完全分离，删空行/全选等正文编辑不再吞掉块。
           绝对定位坐标系与 .jn-html 同为卡片矩形，块的 left/top 语义不变。 */
        .jn-blocks{position:absolute;inset:0;z-index:1;pointer-events:none;overflow:hidden;box-sizing:border-box;
            color:var(--jn-fg);font-family:var(--jn-font);font-size:calc(var(--jn-fs) * 1px);
            line-height:var(--jn-lh);letter-spacing:var(--jn-ls);text-align:var(--jn-align);}
        .jn-editing .jn-html{user-select:text;cursor:text;}
        .jn-html h1{font-size:1.7em;font-weight:800;margin:0 0 .5em;line-height:1.2;}
        .jn-html h2{font-size:1.4em;font-weight:800;margin:0 0 .5em;line-height:1.25;}
        .jn-html h3{font-size:1.18em;font-weight:700;margin:0 0 .5em;}
        .jn-html p,.jn-html ul,.jn-html ol,.jn-html pre,.jn-html blockquote,.jn-html figure{margin:0 0 .6em;}
        .jn-html ul,.jn-html ol{padding-left:1.5em;}
        .jn-html li{margin:.12em 0;}
        .jn-html a{color:#7dd3fc;text-decoration:underline;pointer-events:auto;}
        .jn-html hr{border:0;border-top:1px solid rgba(255,255,255,.3);margin:.7em 0;}
        .jn-html pre{background:rgba(0,0,0,.35);border-radius:5px;padding:8px 10px;white-space:pre-wrap;
            font-family:ui-monospace,Consolas,monospace;font-size:.92em;}
        .jn-html code{font-family:ui-monospace,Consolas,monospace;background:rgba(0,0,0,.3);padding:0 3px;border-radius:3px;}
        .jn-html mark{background:rgba(250,204,21,.45);color:inherit;}
        /* 元素块：绝对定位，可遮挡正文，编辑态可拖动/等比缩放/关闭 */
        .jn-blocks .jn-block{position:absolute;box-sizing:border-box;border-radius:6px;z-index:4;user-select:none;-webkit-user-select:none;pointer-events:auto;}
        .jn-blocks .jn-block *{user-select:none;-webkit-user-select:none;}
        .jn-blocks .jn-block .jn-tbox.editing,.jn-blocks .jn-block .jn-tbox.editing *{user-select:text;-webkit-user-select:text;}
        .jn-blocks .jn-block.sel{outline:1px dashed rgba(94,234,212,.85);}
        .jn-blocks .jn-block.jn-b-img.sel{outline:2px solid rgba(94,234,212,.95);outline-offset:1px;}
        .jn-blocks .jn-block.jn-b-img:hover:not(.sel){outline:none;}
        /* 边框箭头：前后两片全等三角形。前端填充层与卡片背景同一着色，负责融成一体；
           后端描边层只画两腰且裁掉卡片内侧，越出外框的线段藏在便签背面，不与外框打架。 */
        .jn-arrow{position:absolute;box-sizing:border-box;z-index:3;pointer-events:none;}
        .jn-arrow-back{position:absolute;box-sizing:border-box;z-index:2;pointer-events:none;}
        .jn-arrow-fill{position:absolute;inset:0;pointer-events:auto;cursor:move;background-repeat:no-repeat;}
        .jn-arrow-line{position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none;}
        .jn-b-close{position:absolute;right:3px;top:3px;width:18px;height:18px;display:none;align-items:center;
            justify-content:center;border-radius:50%;background:rgba(8,16,22,.86);color:#e6e9ee;cursor:pointer;
            font:14px/1 ${FONT_STACK};z-index:7;border:1px solid rgba(255,255,255,.28);}
        .jn-editing .jn-block:hover .jn-b-close,.jn-editing .jn-block.sel .jn-b-close{display:flex;}
        .jn-b-close:hover{background:#e11d48;color:#fff;}
        .jn-b-resize{position:absolute;right:0;bottom:0;width:14px;height:14px;display:none;pointer-events:auto;
            cursor:nwse-resize;background:rgba(94,234,212,.9);border-radius:3px 0 5px 0;z-index:6;}
        .jn-editing .jn-block:hover .jn-b-resize,.jn-editing .jn-block.sel .jn-b-resize{display:block;}
        .jn-block img{display:block;width:100%;height:100%;object-fit:contain;pointer-events:none;}
        .jn-block .jn-tbox{width:100%;height:100%;min-height:52px;padding:6px 8px;box-sizing:border-box;overflow:auto;
            border-radius:6px;pointer-events:auto;user-select:none;outline:none;word-break:break-word;}
        .jn-block .jn-tbox.editing{user-select:text;}
        .jn-guide{position:absolute;background:#5eead4;pointer-events:none;z-index:30;opacity:.9;}
        .jn-unlink{position:fixed;z-index:100014;padding:2px 7px;border-radius:5px;background:#e11d48;color:#fff;
            border:1px solid rgba(255,255,255,.35);font:11px/1.4 ${FONT_STACK};cursor:pointer;box-shadow:0 4px 12px rgba(0,0,0,.5);}
        .jn-gear,.jn-edit{pointer-events:auto;position:absolute;top:12px;width:22px;height:22px;z-index:5;
            border:1px solid rgba(255,255,255,.18);border-radius:5px;background:rgba(6,20,28,.7);
            color:#dbe6ef;cursor:pointer;display:none;align-items:center;justify-content:center;}
        .jn-gear{right:12px;}
        .jn-edit{right:40px;}
        .jn-active .jn-gear,.jn-active .jn-edit{display:inline-flex;}
        .jn-gear:hover,.jn-edit:hover{background:rgba(20,184,166,.5);}
        .jn-gear svg,.jn-edit svg{width:14px;height:14px;}
        .jn-panel{position:fixed;z-index:100012;pointer-events:auto;background:#1b1e24;color:#e6e9ee;
            border:1px solid #3a414c;border-radius:9px;box-shadow:0 10px 30px rgba(0,0,0,.6);
            font:12px ${FONT_STACK};overflow:hidden;}
        .jn-panel-bar{display:flex;align-items:center;padding:8px 10px;cursor:move;background:#232831;
            border-bottom:1px solid #333b47;user-select:none;font-weight:700;font-size:13px;}
        .jn-panel-close{margin-left:auto;cursor:pointer;color:#9aa4b2;padding:0 3px;}
        .jn-panel-body{padding:10px 12px 12px;max-height:min(72vh,620px);overflow-y:auto;}
        .jn-row{margin-bottom:11px;}
        .jn-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;color:#c7cfda;}
        .jn-val{color:#5eead4;font-variant-numeric:tabular-nums;}
        .jn-panel input[type=range]{width:100%;accent-color:#14b8a6;cursor:pointer;}
        .jn-panel input[type=checkbox]{width:15px;height:15px;accent-color:#14b8a6;cursor:pointer;}
        .jn-hint{color:#7d8794;font-size:11px;line-height:1.5;margin-top:4px;}
        /* 通用颜色弹层：两行预设色 + 清除 + 调色盘 */
        .jn-colorpop{position:fixed;z-index:100013;width:270px;pointer-events:auto;background:#1b1e24;color:#e6e9ee;
            border:1px solid #3a414c;border-radius:9px;box-shadow:0 10px 30px rgba(0,0,0,.6);padding:10px;font:12px ${FONT_STACK};}
        .jn-cp-title{font-weight:700;margin-bottom:8px;font-size:12px;color:#dbe6ef;}
        .jn-cp-grid{display:grid;grid-template-columns:repeat(12,1fr);gap:3px;margin-bottom:8px;}
        .jn-cp-sw{height:17px;border-radius:3px;border:1px solid rgba(255,255,255,.25);cursor:pointer;box-sizing:border-box;}
        .jn-cp-sw:hover{outline:2px solid #5eead4;outline-offset:1px;}
        .jn-cp-clear{grid-column:1/-1;height:24px;margin-bottom:8px;border:1px solid #3a414c;border-radius:5px;
            background:#232831;color:#cbd5e1;cursor:pointer;font-size:11px;}
        .jn-cp-clear:hover{background:#2e3642;}
        .jn-cp-hex{display:flex;align-items:center;gap:6px;margin-bottom:8px;}
        .jn-cp-hex span{color:#9aa4b2;font-size:11px;letter-spacing:.04em;}
        .jn-cp-hex input,.jn-hex{flex:1;min-width:0;height:28px;padding:0 7px;box-sizing:border-box;
            border:1px solid #3a414c;border-radius:5px;background:#232831;color:#dbe6ef;
            font:12px ${FONT_STACK};text-transform:uppercase;}
        .jn-cp-hex input:focus,.jn-hex:focus{outline:1px solid #14b8a6;border-color:#14b8a6;}
        .jn-cp-color{width:100%;height:28px;padding:0;border:1px solid #3a414c;border-radius:5px;background:#232831;cursor:pointer;}
        .jn-colorbtn{display:flex;align-items:center;gap:6px;padding:4px 8px;border:1px solid #3a414c;border-radius:5px;
            background:#232831;color:#cbd5e1;cursor:pointer;font-size:11px;}
        .jn-colorbtn:hover{background:#2e3642;}
        .jn-colorchip{width:14px;height:14px;border-radius:3px;border:1px solid rgba(255,255,255,.3);}
        .jn-colorline{display:flex;align-items:center;gap:6px;}
    `;
    document.head.appendChild(st);
}

/* 常用预设色：两行各 12 */
const PRESET_COLORS = [
    "#ffffff", "#f1f5f9", "#cbd5e1", "#94a3b8", "#64748b", "#475569", "#1e293b", "#0f172a",
    "#ef4444", "#f97316", "#eab308", "#84cc16", "#22c55e", "#14b8a6", "#06b6d4", "#3b82f6",
    "#6366f1", "#a855f7", "#ec4899", "#f43f5e", "#5eead4", "#facc15", "#fb7185", "#93c5fd",
];

/* ==================== 节点透明化（去掉 canvas 自绘的多余外框） ==================== */
function applyNodeStyle(node) {
    try { node.color = "#fff0"; node.bgcolor = "transparent"; } catch (_) {}
    const tid = `jn-transparent-${node.id}`;
    let st = document.getElementById(tid);
    if (!st) { st = document.createElement("style"); st.id = tid; document.head.appendChild(st); }
    const sels = [`[data-node-id="${node.id}"]`, `[data-id="${node.id}"]`, `#node-${node.id}`];
    const rules = sels.map((s) => `${s}{background:transparent!important;background-color:transparent!important;border:none!important;box-shadow:none!important;outline:none!important;}`).join("\n")
        + "\n" + sels.map((s) => `${s} [class*="node-body"],${s} [class*="node-body"]>div{background:transparent!important;background-color:transparent!important;border:none!important;box-shadow:none!important;}`).join("\n");
    st.textContent = rules;
}
function removeNodeStyle(node) { document.getElementById(`jn-transparent-${node.id}`)?.remove(); }

function dedupeWidgets(node) {
    const mine = node._jn?.widget;
    const jn = (node.widgets || []).filter((w) => w && (w.type === "jn_note_view" || w.name === "jn_note"));
    if (jn.length <= 1) return;
    const keep = mine && jn.includes(mine) ? mine : jn[0];
    for (const w of jn) {
        if (w === keep) continue;
        try { w.element?.remove?.(); } catch (_) {}
        const i = node.widgets.indexOf(w); if (i >= 0) node.widgets.splice(i, 1);
    }
}

/* ==================== 编辑态 ==================== */
let editingNode = null;
function caretEnd(editable) {
    editable.focus({ preventScroll: true });
    const r = document.createRange();
    r.selectNodeContents(editable); r.collapse(false);
    const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
}
function selectAll(editable) {
    editable.focus({ preventScroll: true });
    const r = document.createRange(); r.selectNodeContents(editable);
    const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
}
function positionToolbar(node) {
    const st = node._jn; if (!st || st.toolbar.hidden) return;
    const bar = st.toolbar;
    let rect;
    try { rect = st.root.getBoundingClientRect(); } catch (_) { return; }
    const bh = bar.offsetHeight || 40, bw = bar.offsetWidth || 600;
    let top = rect.top - bh - 8, below = false;
    if (top < 4) { top = rect.bottom + 8; below = true; }
    const left = Math.max(4, Math.min(rect.left, innerWidth - bw - 4));
    top = Math.max(4, Math.min(top, innerHeight - bh - 4));
    bar.style.left = left + "px";
    bar.style.top = top + "px";
    bar.dataset.dock = below ? "bottom" : "top";
    positionUnlink();
}
function enterEdit(node) {
    const st = node._jn; if (!st) return;
    if (editingNode && editingNode !== node) saveEdit(editingNode);
    editingNode = node;
    const s = stateOf(node);
    hydrateContent(node);
    st.html.contentEditable = "true";
    st.root.classList.add("jn-active", "jn-editing");
    st.toolbar.hidden = false;
    st.root.dataset.mode = "editor";
    applyState(node);
    positionToolbar(node);
    requestAnimationFrame(() => {
        if (s.html === DEFAULT_TEXT_HTML) selectAll(st.html); else caretEnd(st.html);
        st.updateToolbarOn?.();
        positionToolbar(node);
    });
}
function saveEdit(node, deactivate) {
    const st = node._jn; if (!st) return;
    if (st.html.contentEditable === "true") st.html.contentEditable = "false";
    st.blocksLayer.querySelectorAll(".jn-tbox.editing").forEach((t) => {
        t.classList.remove("editing"); t.contentEditable = "false";
    });
    st.blocksLayer.querySelectorAll(".jn-block.sel").forEach((b) => b.classList.remove("sel"));
    stateOf(node).html = collectHTML(node);
    if (editingNode === node) editingNode = null;
    st.root.classList.remove("jn-editing");
    st.toolbar.hidden = true;
    hideUnlink();
    clearGuides(node);
    st.root.dataset.mode = "display";
    applyState(node); persist(node);
    if (deactivate) {
        try { app.canvas?.deselectNode?.(node); } catch (_) {}
    }
}
function activateNode(node) {
    if (!node._jn) return;
    try { app.canvas?.selectNode?.(node); } catch (_) {}
    node._jn.root.classList.add("jn-active");
}

/* ==================== 富文本命令 ==================== */
function exec(cmd, val) {
    try { document.execCommand("styleWithCSS", false, false); } catch (_) {}
    try { return document.execCommand(cmd, false, val ?? null); } catch (_) { return false; }
}
function saveSel(node) {
    const sel = window.getSelection();
    node._jnSel = sel?.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
}
function restoreSel(node) {
    const r = node._jnSel; if (!r) return;
    const sel = window.getSelection(); sel.removeAllRanges();
    try { sel.addRange(r); } catch (_) {}
}
function pickFile(accept, cb) {
    const input = document.createElement("input");
    input.type = "file"; input.accept = accept; input.style.display = "none";
    input.addEventListener("change", () => {
        const f = input.files?.[0]; if (!f) return;
        const rd = new FileReader();
        rd.onload = () => cb(String(rd.result || ""), f.name);
        rd.readAsDataURL(f);
        input.remove();
    });
    document.body.appendChild(input); input.click();
}
function normalizeHex(color) {
    if (typeof color !== "string") return "#1c3f51";
    const rgb = color.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i);
    if (rgb) return "#" + rgb.slice(1, 4).map((n) => Math.max(0, Math.min(255, +n)).toString(16).padStart(2, "0")).join("").toUpperCase();
    let c = color.trim().replace(/^#/, "");
    if (/^[0-9a-f]{3}$/i.test(c)) c = c.split("").map((x) => x + x).join("");
    if (/^[0-9a-f]{6}$/i.test(c)) return "#" + c.slice(0, 6).toUpperCase();
    return "#1c3f51";
}
function validHex(color) {
    const c = String(color || "").trim().replace(/^#/, "");
    return /^[0-9a-f]{6}$/i.test(c) ? "#" + c.toUpperCase() : null;
}
function hexA(hex, a) {
    const h = normalizeHex(hex);
    const r = parseInt(h.slice(1, 3), 16), g = parseInt(h.slice(3, 5), 16), b = parseInt(h.slice(5, 7), 16);
    return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, a))})`;
}

/* ==================== 通用颜色弹层（预设两行 + 清除 + 调色盘） ==================== */
let colorPop = null;
function closeColorPop() { if (colorPop) { colorPop.remove(); colorPop = null; } }
function openColorPop(anchorRect, title, current, onPick, onClear, clearLabel) {
    closeColorPop();
    const pop = el("div", "jn-colorpop");
    pop.appendChild(el("div", "jn-cp-title", title));
    const grid = el("div", "jn-cp-grid");
    for (const c of PRESET_COLORS) {
        const sw = el("span", "jn-cp-sw"); sw.style.background = c; sw.title = c;
        sw.addEventListener("mousedown", (e) => e.preventDefault());
        sw.addEventListener("click", (e) => { e.stopPropagation(); onPick(c); closeColorPop(); });
        grid.appendChild(sw);
    }
    pop.appendChild(grid);
    const inp = el("input", "jn-cp-color"); inp.type = "color"; inp.value = normalizeHex(current || "#ffffff");
    inp.addEventListener("mousedown", (e) => e.preventDefault());
    inp.addEventListener("input", (e) => onPick(e.target.value));
    const hexRow = el("div", "jn-cp-hex");
    hexRow.appendChild(el("span", "", "HEX"));
    const hex = el("input"); hex.type = "text"; hex.maxLength = 7; hex.placeholder = "#RRGGBB";
    hex.value = normalizeHex(current || "#ffffff");
    const applyHex = (resetInvalid) => {
        const v = validHex(hex.value);
        if (v) { hex.value = v; inp.value = v; onPick(v); }
        else if (resetInvalid) hex.value = normalizeHex(inp.value);
    };
    hex.addEventListener("input", () => applyHex(false));
    hex.addEventListener("change", () => applyHex(true));
    hex.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter") { applyHex(true); closeColorPop(); }
    });
    hexRow.appendChild(hex);
    pop.appendChild(hexRow);
    if (onClear) {
        const clear = el("button", "jn-cp-clear", clearLabel || "去掉颜色（恢复默认）");
        clear.type = "button";
        clear.addEventListener("mousedown", (e) => e.preventDefault());
        clear.addEventListener("click", (e) => { e.stopPropagation(); onClear(); closeColorPop(); });
        pop.appendChild(clear);
    }
    pop.appendChild(inp);
    document.body.appendChild(pop);
    colorPop = pop;
    const w = 270;
    let left = anchorRect ? anchorRect.left : innerWidth / 2 - w / 2;
    let top = anchorRect ? anchorRect.bottom + 6 : innerHeight / 2 - 160;
    if (anchorRect && top + pop.offsetHeight > innerHeight - 8) top = Math.max(8, anchorRect.top - pop.offsetHeight - 6);
    left = Math.max(6, Math.min(left, innerWidth - w - 6));
    top = Math.max(6, Math.min(top, innerHeight - pop.offsetHeight - 6));
    pop.style.left = left + "px"; pop.style.top = top + "px";
    setTimeout(() => {
        const outside = (e) => { if (!pop.contains(e.target)) { closeColorPop(); document.removeEventListener("pointerdown", outside, true); } };
        document.addEventListener("pointerdown", outside, true);
    }, 0);
}

/* ==================== 超链接：编辑态 hover 弹「取消链接」 ==================== */
let unlinkBtn = null, unlinkAnchor = null;
function hideUnlink() { if (unlinkBtn) { unlinkBtn.remove(); unlinkBtn = null; } unlinkAnchor = null; }
function positionUnlink() {
    if (!unlinkBtn || !unlinkAnchor?.isConnected) { if (unlinkBtn) hideUnlink(); return; }
    const r = unlinkAnchor.getBoundingClientRect();
    unlinkBtn.style.left = Math.max(4, r.right - 4) + "px";
    unlinkBtn.style.top = Math.max(4, r.top - 22) + "px";
}
function onHtmlHover(node, e) {
    if (editingNode !== node || node._jn?.html?.contentEditable !== "true") { hideUnlink(); return; }
    const a = e.target.closest("a");
    if (!a) { if (!unlinkBtn?.contains(e.target)) hideUnlink(); return; }
    if (unlinkAnchor === a) { positionUnlink(); return; }
    hideUnlink();
    unlinkAnchor = a;
    unlinkBtn = el("button", "jn-unlink", "✕ 取消链接");
    unlinkBtn.type = "button";
    unlinkBtn.addEventListener("mousedown", (ev) => ev.preventDefault());
    unlinkBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        const sel = window.getSelection(), r = document.createRange();
        r.selectNodeContents(a); sel.removeAllRanges(); sel.addRange(r);
        exec("unlink");
        saveSel(node); hideUnlink();
        stateOf(node).html = collectHTML(node); persist(node);
    });
    document.body.appendChild(unlinkBtn);
    positionUnlink();
}

/* ==================== 元素块：绝对定位 / 拖动 / 缩放 / 吸附对齐 ==================== */
let blockSeq = 0;
function fittedSize(nw, nh, maxW = 240, maxH = 180) {
    if (!nw || !nh) return { w: 200, h: 120 };
    const scale = Math.min(maxW / nw, maxH / nh, 1);
    return { w: Math.max(40, Math.round(nw * scale)), h: Math.max(40, Math.round(nh * scale)) };
}
function fitImageBlock(node, block, img) {
    if (!block || block.dataset.jnFit === "done" || !img) return;
    if (!img.complete || !img.naturalWidth || !img.naturalHeight) return;
    const cw = parseFloat(block.style.width) || 0, ch = parseFloat(block.style.height) || 0;
    const isDefault = (!cw && !ch) || (Math.abs(cw - 200) < 1 && Math.abs(ch - 120) < 1);
    if (isDefault) {
        const size = fittedSize(img.naturalWidth, img.naturalHeight);
        block.style.width = size.w + "px"; block.style.height = size.h + "px";
    }
    block.dataset.jnFit = "done";
    stateOf(node).html = collectHTML(node);
    persist(node);
}
function makeBlock(node, innerHtml, opts = {}) {
    const layer = node._jn?.blocksLayer; if (!layer) return;
    const w = opts.width || 220, h = opts.height || 120;
    const uid = "jnblk" + (++blockSeq) + "_" + Date.now();
    const offset = (blockSeq % 5) * 12 + 6;
    const bg = opts.bg || "";
    const fitAttr = opts.fit ? ' data-jn-fit="done"' : "";
    const html = `<div class="jn-block ${opts.cls || ""}" data-jnblk="${uid}"${fitAttr} contenteditable="false"`
        + ` style="position:absolute;left:${offset}px;top:${offset}px;width:${w}px;height:${h}px;${bg}">`
        + `<span class="jn-b-close" contenteditable="false" title="删除">✕</span>`
        + innerHtml
        + `<span class="jn-b-resize" contenteditable="false" title="${opts.resizeTitle || "等比缩放"}"></span></div>`;
    layer.insertAdjacentHTML("beforeend", html);
    const created = layer.querySelector(`[data-jnblk="${uid}"]`);
    if (created) {
        created.removeAttribute("data-jnblk");
        layer.querySelectorAll(".jn-block.sel").forEach((b) => b !== created && b.classList.remove("sel"));
        created.classList.add("sel");
        const img = created.querySelector("img");
        if (img) {
            if (img.complete && img.naturalWidth) fitImageBlock(node, created, img);
            else img.addEventListener("load", () => fitImageBlock(node, created, img), { once: true });
        }
    }
    if (node._jn?.html) caretEnd(node._jn.html);
    stateOf(node).html = collectHTML(node);
    saveSel(node); persist(node);
}
function clearGuides(node) {
    node._jn?.blocksLayer?.querySelectorAll(".jn-guide").forEach((g) => g.remove());
}
function showGuide(node, axis, pos, a, b) {
    const host = node._jn?.blocksLayer; if (!host) return;
    let g = host.querySelector(`.jn-guide[data-axis="${axis}"]`);
    if (!g) { g = el("div", "jn-guide"); g.dataset.axis = axis; host.appendChild(g); }
    if (axis === "v") {
        g.style.left = pos + "px"; g.style.top = Math.min(a, b) + "px";
        g.style.width = "1px"; g.style.height = Math.max(4, Math.abs(b - a)) + "px";
    } else {
        g.style.top = pos + "px"; g.style.left = Math.min(a, b) + "px";
        g.style.height = "1px"; g.style.width = Math.max(4, Math.abs(b - a)) + "px";
    }
}
/* 吸附：把 block 的候选 left/top 对齐到其他块的边/中线，返回吸附后的值与辅助线 */
function snapBlock(node, block, left, top, w, h, resizing) {
    const others = [...node._jn.blocksLayer.querySelectorAll(".jn-block")].filter((b) => b !== block);
    let bestX = null, bestY = null, TH = 7;
    const edgesX = [left, left + w / 2, left + w];
    const edgesY = [top, top + h / 2, top + h];
    for (const o of others) {
        const ol = parseFloat(o.style.left) || 0, ot = parseFloat(o.style.top) || 0;
        const ow = o.offsetWidth || 0, oh = o.offsetHeight || 0;
        const ox = [ol, ol + ow / 2, ol + ow], oy = [ot, ot + oh / 2, ot + oh];
        for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
            const dx = ox[j] - edgesX[i];
            if (Math.abs(dx) <= TH && (!bestX || Math.abs(dx) < Math.abs(bestX.d))) bestX = { d: dx, shift: dx, guide: ox[j], span: [Math.min(ot, top), Math.max(ot + oh, top + h)] };
            const dy = oy[j] - edgesY[i];
            if (Math.abs(dy) <= TH && (!bestY || Math.abs(dy) < Math.abs(bestY.d))) bestY = { d: dy, shift: dy, guide: oy[j], span: [Math.min(ol, left), Math.max(ol + ow, left + w)] };
        }
    }
    let nl = bestX ? left + bestX.shift : left;
    let nt = bestY ? top + bestY.shift : top;
    clearGuides(node);
    if (bestX) showGuide(node, "v", bestX.guide, bestX.span[0], bestX.span[1]);
    if (bestY) showGuide(node, "h", bestY.guide, bestY.span[0], bestY.span[1]);
    return { left: nl, top: nt };
}
function installBlockInteractions(node) {
    const host = node._jn?.blocksLayer, body = node._jn?.html;
    if (!host || !body || host._jnBlockBound) return;
    host._jnBlockBound = true;
    host.querySelectorAll(".jn-b-img").forEach((block) => {
        const img = block.querySelector("img"); if (!img) return;
        if (img.complete && img.naturalWidth) fitImageBlock(node, block, img);
        else img.addEventListener("load", () => fitImageBlock(node, block, img), { once: true });
    });
    let drag = null;
    host.addEventListener("pointerdown", (e) => {
        if (body.contentEditable !== "true") return; // 非编辑态：块不交互，交给画布桥接移动便签
        const activeTb = host.querySelector(".jn-tbox.editing");
        if (activeTb && e.target !== activeTb && !activeTb.contains(e.target)) {
            activeTb.classList.remove("editing"); activeTb.contentEditable = "false";
            stateOf(node).html = collectHTML(node); persist(node);
        }
        const block = e.target.closest(".jn-block");
        if (!block) { host.querySelectorAll(".jn-block.sel").forEach((b) => b.classList.remove("sel")); clearGuides(node); return; }
        const multi = e.ctrlKey || e.metaKey;
        // Ctrl/Cmd 点击 = 多选切换；被取消选中的块不参与后续拖动
        if (multi) {
            if (block.classList.contains("sel")) {
                block.classList.remove("sel");
                return;
            }
            block.classList.add("sel");
        } else if (!block.classList.contains("sel")) {
            host.querySelectorAll(".jn-block.sel").forEach((b) => b.classList.remove("sel"));
            block.classList.add("sel");
        }
        // 焦点归块层：之后按 Delete / 方向键作用于元素，正文里的 Backspace 只删正文
        host.focus({ preventScroll: true });
        // 文字框已进入框内编辑时，保留其文本选区（不拖动）；否则单击拖动整个框、双击进入框内编辑
        const tb = e.target.closest(".jn-tbox");
        if (tb && tb.classList.contains("editing")) return;
        const act = e.target.closest(".jn-b-close,.jn-b-resize");
        // 关闭键/缩放柄永远只作用于被点的单块，不受多选影响
        if (act) {
            host.querySelectorAll(".jn-block.sel").forEach((b) => b !== block && b.classList.remove("sel"));
            block.classList.add("sel");
        }
        // 文字框未进入编辑时保留默认行为，避免 dblclick 被吞；其他情况阻止默认防止选中文字
        if (!(tb && !tb.classList.contains("editing"))) e.preventDefault();
        e.stopPropagation(); e.stopImmediatePropagation();
        if (act?.classList.contains("jn-b-close")) {
            block.remove(); clearGuides(node);
            stateOf(node).html = collectHTML(node); persist(node); return;
        }
        const isResize = !!act?.classList.contains("jn-b-resize");
        // Alt 拖动 = 复制所有已选块（偏移 14px），随后拖动副本；原块留在原位
        let movedBlock = block;
        if (e.altKey && !isResize) {
            const source = [...host.querySelectorAll(".jn-block.sel")];
            host.querySelectorAll(".jn-block.sel").forEach((b) => b.classList.remove("sel"));
            let last = null;
            for (const src of source) {
                const copy = src.cloneNode(true);
                copy.style.left = ((parseFloat(src.style.left) || 0) + 14) + "px";
                copy.style.top = ((parseFloat(src.style.top) || 0) + 14) + "px";
                src.after(copy);
                copy.classList.add("sel");
                last = copy;
            }
            if (last) movedBlock = last;
            stateOf(node).html = collectHTML(node);
        }
        const members = [...host.querySelectorAll(".jn-block.sel")].map((el) => ({
            el, left: parseFloat(el.style.left) || 0, top: parseFloat(el.style.top) || 0,
        }));
        const tb0 = movedBlock.querySelector(".jn-tbox");
        drag = {
            kind: isResize ? "resize" : "move", block: movedBlock, members,
            x: e.clientX, y: e.clientY, pid: e.pointerId,
            left: parseFloat(movedBlock.style.left) || 0, top: parseFloat(movedBlock.style.top) || 0,
            w: movedBlock.offsetWidth, h: movedBlock.offsetHeight,
            free: !!tb0,
            fontPx: tb0 ? (parseFloat(tb0.style.fontSize) || parseFloat(getComputedStyle(tb0).fontSize) || 22) : 0,
        };
        // 不设 setPointerCapture：捕获到 host 会把 dblclick 的 target 改成 html，导致无法双击文字框进入编辑。
        // 改用 document 级 pointermove/up 完成拖动（下方），pointerId 匹配避免多指串扰。
    }, true);
    const move = (e) => {
        if (!drag || e.pointerId !== drag.pid) return;
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (drag.kind === "resize") {
            let w, h;
            if (drag.free) {
                w = Math.max(100, drag.w + dx);
                h = Math.max(56, drag.h + dy);
                // 拖框角时文字随框等比缩放；便签本体缩放不走这里，框内字号保持不变
                const tb = drag.block.querySelector(".jn-tbox");
                if (tb && drag.fontPx) tb.style.fontSize = Math.max(6, Math.min(999, drag.fontPx * w / drag.w)).toFixed(1) + "px";
            } else {
                w = Math.max(60, drag.w + dx);
                const aspect = drag.h > 0 ? drag.w / drag.h : 1;
                h = Math.max(40, Math.round(w / aspect));
            }
            snapBlock(node, drag.block, drag.left, drag.top, w, h, true);
            drag.block.style.width = w + "px";
            drag.block.style.height = h + "px";
            if (drag.block.classList.contains("jn-b-img")) drag.block.dataset.jnFit = "done";
        } else {
            const snapped = snapBlock(node, drag.block, drag.left + dx, drag.top + dy, drag.w, drag.h, false);
            const ox = snapped.left - drag.left, oy = snapped.top - drag.top;
            for (const m of drag.members) {
                m.el.style.left = (m.left + ox) + "px";
                m.el.style.top = (m.top + oy) + "px";
            }
        }
        e.preventDefault();
    };
    const end = (e) => {
        if (!drag || (e && e.pointerId !== drag.pid)) return;
        drag = null; clearGuides(node);
        stateOf(node).html = collectHTML(node);
        persist(node);
    };
    document.addEventListener("pointermove", move, true);
    document.addEventListener("pointerup", end, true);
    document.addEventListener("pointercancel", end, true);
    host.addEventListener("dblclick", (e) => {
        // 层级顺序：便签未进入编辑态时，首次双击只激活便签编辑，不越级进入元素编辑
        if (body.contentEditable !== "true") return;
        const imgBlock = e.target.closest(".jn-block.jn-b-img");
        if (imgBlock) {
            // 双击图片：打开文件选择器更换图片，原位保留尺寸并重新按新图比例贴合
            e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
            host.querySelectorAll(".jn-block.sel").forEach((b) => b !== imgBlock && b.classList.remove("sel"));
            imgBlock.classList.add("sel");
            pickFile("image/*", (data) => {
                const img = imgBlock.querySelector("img");
                if (!img) return;
                img.src = data;
                const size = fittedSize(img.naturalWidth, img.naturalHeight);
                imgBlock.style.width = size.w + "px"; imgBlock.style.height = size.h + "px";
                imgBlock.dataset.jnFit = "done";
                stateOf(node).html = collectHTML(node);
                persist(node);
            });
            return;
        }
        const tb = e.target.closest(".jn-tbox"); if (!tb) return;
        e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
        tb.classList.add("editing");
        tb.contentEditable = "true";
        caretEnd(tb);
        saveSel(node);
    }, true);
    // 元素快捷键挂在根节点：焦点可能仍在正文（块本身不抢焦点），挂在块层会漏掉 Delete
    node._jn.root.addEventListener("keydown", (e) => {
        // 文本框内 Ctrl/Cmd+A 只选本框文字，选区不扩散到整张便签
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
            const tb = e.target.closest?.(".jn-tbox.editing");
            if (!tb) return;
            e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
            const r = document.createRange(); r.selectNodeContents(tb);
            const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
            saveSel(node);
            return;
        }
        // 元素快捷键：仅当编辑态、有选中块、且焦点不在「正在编辑的文本框」内时生效
        if (body.contentEditable !== "true") return;
        if (e.target.closest?.(".jn-tbox.editing")) return;
        if (e.target.closest?.(".jn-html")) return; // 焦点在正文：Backspace / Delete 只编辑正文
        const selBlocks = [...host.querySelectorAll(".jn-block.sel")];
        if (!selBlocks.length) return;
        const commit = () => { stateOf(node).html = collectHTML(node); persist(node); };
        if (e.key === "Delete" || e.key === "Backspace") {
            e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
            selBlocks.forEach((b) => b.remove());
            clearGuides(node); commit(); return;
        }
        const step = e.shiftKey ? 10 : 1;
        const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
        if (delta) {
            e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
            for (const b of selBlocks) {
                b.style.left = ((parseFloat(b.style.left) || 0) + delta[0]) + "px";
                b.style.top = ((parseFloat(b.style.top) || 0) + delta[1]) + "px";
            }
            commit();
        }
    }, true);
    // 粘贴：HTML 一律过清洗 + 扁平化，杜绝把元素块结构粘进正文/文本框形成嵌套幽灵框
    // 正文与元素块分属两层，两处都要监听
    const onPaste = (e) => {
        if (body.contentEditable !== "true") return;
        const cd = e.clipboardData;
        if (!cd) return;
        const html = cd.getData("text/html");
        if (!html) return; // 纯文本走浏览器默认
        e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
        const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
        const root = doc.body.firstChild || doc.createElement("div");
        flattenBlocks(root, true);
        stripPastedBackground(root);
        const clean = sanitizeHTML(root.innerHTML);
        exec("insertHTML", clean);
        const sel = window.getSelection();
        let anchor = sel?.anchorNode;
        if (anchor?.nodeType === 3) anchor = anchor.parentElement;
        const box = anchor?.closest?.(".jn-tbox.editing");
        if (box) fitTextBlock(node, box.closest(".jn-block"));
        stateOf(node).html = collectHTML(node);
        saveSel(node); persist(node);
    };
    body.addEventListener("paste", onPaste, true);
    host.addEventListener("paste", onPaste, true);
}

/* 文本框内容变多时自动放大所属块，保证文字与右上关闭键、右下缩放柄都在可视范围内 */
function fitTextBlock(node, block) {
    if (!block) return;
    const box = block.querySelector(".jn-tbox"); if (!box) return;
    const measure = () => {
        const needH = Math.max(96, box.scrollHeight + 4), needW = Math.max(190, box.scrollWidth + 4);
        const w = Math.max(parseFloat(block.style.width) || 190, Math.min(520, needW));
        const h = Math.max(parseFloat(block.style.height) || 72, Math.min(420, needH));
        block.style.width = w + "px"; block.style.height = h + "px";
    };
    measure();
    requestAnimationFrame(() => {
        measure();
        // 块超出当前编辑区时同步撑高节点，保证缩放柄与关闭键不被滚出可视区
        const bottom = (parseFloat(block.style.top) || 0) + block.offsetHeight + 24;
        if (bottom > node.size[1]) {
            try { node.setSize([node.size[0], Math.ceil(bottom)]); } catch (_) {}
        }
    });
    block.classList.add("sel");
    node._jn?.blocksLayer?.querySelectorAll(".jn-block.sel").forEach((b) => { if (b !== block) b.classList.remove("sel"); });
}

/* 载入已有工作流时展平历史脏块，并把结果回写持久化 */
function cleanLoadedHTML(node, host) {
    const before = host.innerHTML;
    flattenBlocks(host, false);
    if (host.innerHTML !== before) {
        stateOf(node).html = collectHTML(node);
        persist(node);
    }
}

/* ==================== 块边框设置面板 ==================== */
let blockPanel = null;
function closeBlockPanel() { if (blockPanel) { blockPanel.remove(); blockPanel = null; } }
function openBlockPanel(node, anchorRect) {
    closeBlockPanel();
    const host = node._jn?.blocksLayer; if (!host) return;
    let block = host.querySelector(".jn-block.sel") || host.querySelector(".jn-block");
    if (!block) return;
    const panel = el("div", "jn-panel");
    const bar = el("div", "jn-panel-bar", "元素框 · 边框设置");
    const close = el("span", "jn-panel-close", "×"); bar.appendChild(close);
    const body = el("div", "jn-panel-body");
    panel.append(bar, body); document.body.appendChild(panel);
    blockPanel = panel;
    const commit = () => { stateOf(node).html = collectHTML(node); persist(node); };
    const borderOn = (block.style.borderStyle !== "none" && block.style.borderWidth !== "0px") || /border/.test(block.style.cssText || "");
    // 显示/隐藏边框线
    const rowC = el("div", "jn-row");
    const lab = el("label", "jn-head"); lab.appendChild(el("span", "", "显示边框线"));
    const cb = el("input"); cb.type = "checkbox"; cb.checked = !!borderOn;
    cb.addEventListener("change", () => {
        if (cb.checked) {
            const w = block.dataset.bw || "1px", c = block.dataset.bc || "#7dd3fc";
            block.style.border = `${w} solid ${c}`;
        } else {
            block.dataset.bw = block.style.borderWidth || "1px";
            block.dataset.bc = block.style.borderColor || "#7dd3fc";
            block.style.border = "0px solid transparent";
        }
        commit();
    });
    lab.appendChild(cb); rowC.appendChild(lab); body.appendChild(rowC);
    // 边线粗细
    const rowW = el("div", "jn-row");
    const headW = el("div", "jn-head"); headW.appendChild(el("span", "", "边线粗细"));
    const valW = el("span", "jn-val", (parseFloat(block.style.borderWidth) || 1) + "px"); headW.appendChild(valW); rowW.appendChild(headW);
    const rw = el("input"); rw.type = "range"; rw.min = 0; rw.max = 8; rw.step = 1; rw.value = parseFloat(block.style.borderWidth) || 1;
    rw.addEventListener("input", () => {
        const c = block.dataset.bc || block.style.borderColor || "#7dd3fc";
        block.style.border = `${rw.value}px solid ${c}`; block.dataset.bw = rw.value + "px";
        valW.textContent = rw.value + "px"; commit();
    });
    rowW.appendChild(rw); body.appendChild(rowW);
    // 边线颜色（预设+调色盘）
    const rowBC = el("div", "jn-row");
    const btnBC = el("button", "jn-colorbtn");
    const chipBC = el("span", "jn-colorchip"); chipBC.style.background = block.style.borderColor || "#7dd3fc";
    btnBC.append(chipBC, document.createTextNode("边线颜色"));
    btnBC.addEventListener("mousedown", (e) => e.preventDefault());
    btnBC.addEventListener("click", (e) => {
        e.stopPropagation();
        openColorPop(btnBC.getBoundingClientRect(), "边线颜色", block.style.borderColor || "#7dd3fc", (c) => {
            const w = block.dataset.bw || block.style.borderWidth || "1px";
            block.style.border = `${w} solid ${c}`; block.dataset.bc = c; chipBC.style.background = c; commit();
        }, null);
    });
    rowBC.appendChild(btnBC); body.appendChild(rowBC);
    // 背景色（文字框有效，图片无效）
    if (block.querySelector(".jn-tbox")) {
        const rowBG = el("div", "jn-row");
        const btnBG = el("button", "jn-colorbtn");
        const chipBG = el("span", "jn-colorchip"); chipBG.style.background = block.style.backgroundColor || "transparent";
        btnBG.append(chipBG, document.createTextNode("文字框背景色"));
        btnBG.addEventListener("mousedown", (e) => e.preventDefault());
        btnBG.addEventListener("click", (e) => {
            e.stopPropagation();
            openColorPop(btnBG.getBoundingClientRect(), "文字框背景色", block.style.backgroundColor || "#ffffff", (c) => {
                block.style.backgroundColor = c; chipBG.style.background = c; commit();
            }, () => { block.style.backgroundColor = "transparent"; chipBG.style.background = "transparent"; commit(); });
        });
        rowBG.appendChild(btnBG); body.appendChild(rowBG);
    } else {
        body.appendChild(el("div", "jn-hint", "图片元素框不设背景色。"));
    }
    // 定位
    const pw = 268;
    let left = anchorRect ? anchorRect.right + 8 : innerWidth / 2 - pw / 2;
    let top = anchorRect ? anchorRect.top - 20 : innerHeight / 2 - 200;
    if (anchorRect && left + pw > innerWidth - 8) left = anchorRect.left - pw - 8;
    left = Math.max(8, Math.min(left, innerWidth - pw - 8));
    top = Math.max(8, Math.min(top, innerHeight - 260));
    panel.style.width = pw + "px"; panel.style.left = left + "px"; panel.style.top = top + "px";
    close.addEventListener("click", closeBlockPanel);
    let drag = null;
    bar.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, y: e.clientY, l: panel.offsetLeft, t: panel.offsetTop }; bar.setPointerCapture(e.pointerId); });
    bar.addEventListener("pointermove", (e) => { if (!drag) return; panel.style.left = Math.max(0, drag.l + e.clientX - drag.x) + "px"; panel.style.top = Math.max(0, drag.t + e.clientY - drag.y) + "px"; });
    bar.addEventListener("pointerup", () => { drag = null; });
    setTimeout(() => {
        const outside = (e) => { if (!panel.contains(e.target)) { closeBlockPanel(); document.removeEventListener("pointerdown", outside, true); } };
        document.addEventListener("pointerdown", outside, true);
    }, 0);
}

/* ==================== 悬浮工具条 ==================== */
const ICO = {
    bold:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4h6a4 4 0 0 1 0 8H7z"/><path d="M7 12h7a4 4 0 0 1 0 8H7z"/></svg>',
    italic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M10 4h9M5 20h9M15 4L9 20"/></svg>',
    under:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4v7a5 5 0 0 0 10 0V4"/><path d="M5 21h14"/></svg>',
    link:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 15l6-6"/><path d="M11 7l1.5-1.5a4 4 0 0 1 5.7 5.7L16.5 13"/><path d="M13 17l-1.5 1.5a4 4 0 0 1-5.7-5.7L7.5 11"/></svg>',
    image:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9" r="1.5"/><path d="M4 18l5-5 4 4 3-3 4 4"/></svg>',
    tbox:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 10h10M7 14h7"/></svg>',
    frame:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="1.5"/><rect x="6.5" y="7.5" width="11" height="9" rx="1" stroke-dasharray="2 2"/></svg>',
    hr:     '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 12h18"/></svg>',
    alignL: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 6h18M3 12h12M3 18h18"/></svg>',
    alignC: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 6h18M6 12h12M3 18h18"/></svg>',
    alignR: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 6h18M9 12h12M3 18h18"/></svg>',
    justify: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 6h18M3 12h18M3 18h18"/></svg>',
    undo:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 7L4 12l5 5"/><path d="M4 12h10a6 6 0 0 1 0 12"/></svg>',
    redo:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 7l5 5-5 5"/><path d="M20 12H10a6 6 0 0 0 0 12"/></svg>',
    clear:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 16l8-8 6 6-8 8H4z"/><path d="M12 8l3-3 6 6-3 3"/></svg>',
    lh:     '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/><path d="M2 4v16" stroke-dasharray="2 2"/></svg>',
    ls:     '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M3 12h3M10 12h4M17 12h4"/><circle cx="8" cy="12" r="1" fill="currentColor"/><circle cx="15" cy="12" r="1" fill="currentColor"/></svg>',
};
// value 保持原系统字体名（兼容旧工作流保存的字体状态），label 用中文名 + 中/英标记
const FONT_OPTIONS = [
    { v: "", label: "默认字体" },
    { v: "PingFang SC", label: "苹方 ·中" },
    { v: "Microsoft YaHei", label: "微软雅黑 ·中" },
    { v: "DengXian", label: "等线 ·中" },
    { v: "SimHei", label: "黑体 ·中" },
    { v: "SimSun", label: "宋体 ·中" },
    { v: "KaiTi", label: "楷体 ·中" },
    { v: "FangSong", label: "仿宋 ·中" },
    { v: "Hiragino Sans GB", label: "冬青黑体 ·中" },
    { v: "Source Han Sans SC", label: "思源黑体 ·中" },
    { v: "Arial", label: "Arial ·英" },
    { v: "Georgia", label: "Georgia ·英" },
    { v: "Times New Roman", label: "Times New Roman ·英" },
    { v: "Consolas", label: "Consolas ·英" },
    { v: "Impact", label: "Impact ·英" },
];
function buildToolbar(node, bar) {
    const s = stateOf(node);
    const btn = (label, title, fn, opts = {}) => {
        const b = el("button", opts.cls || "");
        b.innerHTML = label; b.type = "button"; b.title = title;
        b.addEventListener("mousedown", (e) => { e.preventDefault(); saveSel(node); });
        b.addEventListener("click", (e) => {
            e.stopPropagation();
            const html = getEditable(node);
            html?.focus({ preventScroll: true });
            restoreSel(node);
            fn(b);
            saveSel(node);
            updateOn();
        });
        bar.appendChild(b);
        return b;
    };
    const sep = () => bar.appendChild(el("span", "jn-tb-sep"));
    // 字号：数字输入即时生效，左右按钮微调；不设下拉选项，安全范围内不设硬上限
    const fsBox = el("span", "jn-fs-box");
    const fsInput = document.createElement("input");
    fsInput.type = "number"; fsInput.className = "jn-tb-input"; fsInput.title = "字号（回车或点击空白处生效）";
    fsInput.step = "1"; fsInput.min = "1"; fsInput.value = String(s.fontSize || 22);
    // 一次性应用：整值写入选区，不再逐字触发（逐字会生成嵌套 span、并产生 4px 之类的中间值）
    const fsCommit = () => {
        const v = +fsInput.value;
        if (fsInput.value === "" || !Number.isFinite(v) || v < 1 || v > 999) {
            fsInput.value = String(caretFontPx()); return;
        }
        applyFontSize(v);
        fsInput.value = String(v);
    };
    // 聚焦输入框时先存正文选区；number 输入框的 mousedown 不能 preventDefault，
    // 否则无法用鼠标拖选数字。选区靠 _jnSel 保存，应用时从 Range 取，不依赖实时 selection。
    fsInput.addEventListener("mousedown", () => saveSel(node));
    fsInput.addEventListener("focus", () => fsInput.select());
    fsInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); fsCommit(); fsInput.blur(); }
    });
    fsInput.addEventListener("change", fsCommit);   // 失焦 / 上下键微调后提交
    const fsStep = (delta) => {
        const cur = Number.isFinite(+fsInput.value) && +fsInput.value >= 1 ? +fsInput.value : caretFontPx();
        const v = Math.max(1, Math.min(999, cur + delta));
        applyFontSize(v);
        fsInput.value = String(v);
        updateOn();
    };
    const fsDown = el("button", "jn-fs-step", "−"); fsDown.type = "button"; fsDown.title = "减小字号";
    const fsUp = el("button", "jn-fs-step", "+"); fsUp.type = "button"; fsUp.title = "增大字号";
    fsDown.addEventListener("mousedown", (e) => { e.preventDefault(); saveSel(node); });
    fsDown.addEventListener("click", (e) => { e.stopPropagation(); fsStep(-1); });
    fsUp.addEventListener("mousedown", (e) => { e.preventDefault(); saveSel(node); });
    fsUp.addEventListener("click", (e) => { e.stopPropagation(); fsStep(1); });
    fsBox.append(fsDown, fsInput, fsUp);
    bar.appendChild(fsBox);
    sep();
    btn(ICO.bold, "加粗 (Ctrl+B)", () => exec("bold"), { cls: "jn-b" });
    btn(ICO.italic, "斜体 (Ctrl+I)", () => exec("italic"), { cls: "jn-i" });
    btn(ICO.under, "下划线 (Ctrl+U)", () => exec("underline"), { cls: "jn-u" });
    sep();
    // 字体（系统字体名，不内嵌）
    const fontSel = document.createElement("select"); fontSel.className = "jn-tb-sel"; fontSel.title = "字体"; fontSel.style.minWidth = "76px";
    FONT_OPTIONS.forEach((f) => {
        const o = document.createElement("option"); o.value = f.v; o.textContent = f.label; fontSel.appendChild(o);
    });
    fontSel.value = s.fontFamily || "";
    fontSel.addEventListener("mousedown", () => saveSel(node));
    fontSel.addEventListener("change", (e) => {
        const html = getEditable(node); html?.focus({ preventScroll: true }); restoreSel(node);
        const fam = e.target.value || FONT_STACK;
        applyFontFamily(fam);
        s.fontFamily = e.target.value; applyState(node); persist(node); saveSel(node); updateOn();
    });
    bar.appendChild(fontSel);
    sep();
    // 字色 / 文字背景色：预设两行 + 调色盘 + 清除
    const mkColorBtn = (title, key, isBack) => {
        const wrap = el("button", "");
        wrap.type = "button"; wrap.title = title;
        wrap.innerHTML = `<span style="display:inline-flex;width:14px;height:14px;border-radius:3px;border:1px solid rgba(255,255,255,.35);align-items:center;justify-content:center;font-size:11px;font-weight:800;background:${isBack ? "#facc15" : s.fontColor};color:${isBack ? "#111" : "#fff"}">A</span>`;
        wrap.addEventListener("mousedown", (e) => e.preventDefault());
        wrap.addEventListener("click", (e) => {
            e.stopPropagation();
            const html = getEditable(node); html?.focus({ preventScroll: true }); restoreSel(node);
            openColorPop(wrap.getBoundingClientRect(), title, isBack ? "#facc15" : s.fontColor,
                (c) => {
                    const html = getEditable(node); html?.focus({ preventScroll: true }); restoreSel(node);
                    if (isBack) exec("hiliteColor", c);
                    else { s.fontColor = c; applyState(node); exec("foreColor", c); }
                    persist(node); saveSel(node);
                },
                isBack
                    ? () => { exec("hiliteColor", "transparent"); saveSel(node); }
                    : () => { s.fontColor = defaultState().fontColor; applyState(node); exec("foreColor", s.fontColor); persist(node); saveSel(node); });
        });
        bar.appendChild(wrap); return wrap;
    };
    mkColorBtn("文字颜色", "fontColor", false);
    mkColorBtn("文字背景色", "hilite", true);
    sep();
    // 行距 / 字距（各自作用于主文本或选中的文字框）
    const lhSel = document.createElement("select"); lhSel.className = "jn-tb-sel"; lhSel.title = "行距";
    [1, 1.15, 1.3, 1.5, 1.8, 2, 2.5].forEach((v) => {
        const o = document.createElement("option"); o.value = String(v); o.textContent = "行距 " + v; lhSel.appendChild(o);
    });
    lhSel.value = String(s.lineHeight ?? 1);
    lhSel.addEventListener("mousedown", () => saveSel(node));
    lhSel.addEventListener("change", (e) => applySpacing(node, "lineHeight", +e.target.value));
    bar.appendChild(lhSel);
    const lsSel = document.createElement("select"); lsSel.className = "jn-tb-sel"; lsSel.title = "字距（横距）";
    [0, 0.5, 1, 2, 3, 5, 8].forEach((v) => {
        const o = document.createElement("option"); o.value = String(v); o.textContent = "字距 " + v; lsSel.appendChild(o);
    });
    lsSel.value = String(s.letterSpacing || 0);
    lsSel.addEventListener("mousedown", () => saveSel(node));
    lsSel.addEventListener("change", (e) => applySpacing(node, "letterSpacing", +e.target.value));
    bar.appendChild(lsSel);
    sep();
    // 超链接：新窗口打开；再次点按钮时若选区已在链接内则 exec unlink
    btn(ICO.link, "超链接（新窗口打开；选中链接再点可取消）", () => {
        const sel = window.getSelection();
        const inLink = sel?.anchorNode && (sel.anchorNode.nodeType === 3 ? sel.anchorNode.parentElement : sel.anchorNode)?.closest("a");
        if (inLink) {
            const r = document.createRange(); r.selectNodeContents(inLink);
            sel.removeAllRanges(); sel.addRange(r); exec("unlink");
        } else {
            const url = window.prompt("链接地址（http/https）：", "https://");
            if (url && /^https?:\/\//i.test(url.trim())) exec("createLink", url.trim());
        }
    });
    btn(ICO.image, "插入图片（编辑态可拖动/按图片比例缩放，随工作流保存）", () => pickFile("image/*", (data) => {
        const probe = new Image();
        const insert = (w, h, fit) => makeBlock(node, `<img src="${data}" alt="图片">`, {
            width: w, height: h, cls: "jn-b-img", fit, resizeTitle: "按图片比例缩放",
        });
        probe.onload = () => { const size = fittedSize(probe.naturalWidth, probe.naturalHeight); insert(size.w, size.h, true); };
        probe.onerror = () => insert(200, 120, false);
        probe.src = data;
    }));
    btn(ICO.tbox, "插入文本框（双击框内文字编辑）", () => {
        makeBlock(node, '<div class="jn-tbox" contenteditable="false">在此输入文本…</div>', {
            width: 190, height: 72, resizeTitle: "自由调整尺寸",
            bg: "background-color:rgba(255,255,255,.06);border:1px solid rgba(125,211,252,.55);",
        });
    });
    btn(ICO.frame, "元素框边框设置", () => openBlockPanel(node, bar.getBoundingClientRect()));
    btn(ICO.hr, "插入分割线", () => exec("insertHorizontalRule"));
    sep();
    btn(ICO.alignL, "左对齐", () => applyAlign(node, "left"), { cls: "jn-al" });
    btn(ICO.alignC, "居中", () => applyAlign(node, "center"), { cls: "jn-ac" });
    btn(ICO.alignR, "右对齐", () => applyAlign(node, "right"), { cls: "jn-ar" });
    btn(ICO.justify, "等宽（两端对齐，撑满文本框宽度）", () => applyAlign(node, "justify"), { cls: "jn-aj" });
    sep();
    btn(ICO.undo, "撤销", () => exec("undo"));
    btn(ICO.redo, "重做", () => exec("redo"));
    btn(ICO.clear, "清除格式", () => { exec("removeFormat"); });

    const updateOn = () => {
        // Word 式：字号框数字跟随光标 / 选区文字的实际字号；仅当输入框自身持有焦点时
        // （用户正在敲数字）不覆盖，避免打字过程中数字被改回去。
        if (document.activeElement !== fsInput) fsInput.value = String(caretFontPx());
        if (document.activeElement !== lhSel) lhSel.value = String(caretLineHeight());
        if (document.activeElement !== fontSel) fontSel.value = s.fontFamily || "";
        const map = [["加粗 (Ctrl+B)", "bold"], ["斜体 (Ctrl+I)", "italic"], ["下划线 (Ctrl+U)", "underline"]];
        for (const b of bar.querySelectorAll("button")) {
            for (const [title, cmd] of map) if (b.title === title) {
                try { b.classList.toggle("on", document.queryCommandState(cmd)); } catch (_) {}
            }
        }
        for (const [cls, al] of [["jn-al", "left"], ["jn-ac", "center"], ["jn-ar", "right"], ["jn-aj", "justify"]]) {
            const b = bar.querySelector("." + cls); if (b) b.classList.toggle("on", s.textAlign === al);
        }
    };
    node._jnUpdateOn = updateOn;
    // 光标 / 选区一移动就刷新字号框（Word 实时联动）。只在便签处于编辑态时响应。
    document.addEventListener("selectionchange", () => {
        if (editingNode !== node || !node._jn?.toolbar?.isConnected) return;
        if (node._jn.toolbar.hidden) return;
        // 光标 / 选区移动时更新保存的 Range，字号框据此实时跟随（Word 式）。
        // 焦点在字号输入框时跳过——那时 _jnSel 要保留正文选区供应用。
        if (document.activeElement !== fsInput && !node._jnFsApplying) {
            const sel = window.getSelection();
            const host = getEditable(node);
            if (sel?.rangeCount && host?.contains(sel.anchorNode)) saveSel(node);
        }
        try { updateOn(); } catch (_) {}
    });
    // 字号与字体各自套一层 span：取选区的 DOM 片段（保留内部已有样式）再包新样式。
    // 不用 insertHTML 重建纯文本，否则后设的属性会把先设的样式 span 整段吃掉。
    function wrapSelection(prop, value) {
        const sel = window.getSelection();
        const host = getEditable(node);
        if (!sel || !sel.rangeCount || sel.isCollapsed || !host) return false;
        const range = sel.getRangeAt(0);
        if (!host.contains(range.commonAncestorContainer)) return false;
        const frag = range.extractContents();
        if (!frag.hasChildNodes()) return false;
        const span = document.createElement("span");
        span.style.setProperty(prop, value);
        span.appendChild(frag);
        range.insertNode(span);
        const r = document.createRange(); r.selectNodeContents(span);
        sel.removeAllRanges(); sel.addRange(r);
        saveSel(node);
        return true;
    }
    /* 读取光标 / 选区所在文字的实际字号（px）。
       优先取最近一层 inline font-size（便签内 span / 文本框 .jn-tbox 的缩放字号），
       没有则回落到宿主 computed style，最后回落全局字号。
       Word 式体验的核心：字号框数字跟着光标走，而不是永远显示全局默认字号。 */
    function caretFontPx() {
        const host = getEditable(node);
        const pick = (el) => {
            if (!el || !host?.contains(el)) return null;
            let cur = el;
            while (cur && cur !== host) {
                const inline = parseFloat(cur.style?.fontSize);
                if (Number.isFinite(inline) && inline > 0) return Math.round(inline);
                cur = cur.parentElement;
            }
            try {
                const px = parseFloat(getComputedStyle(el).fontSize);
                if (Number.isFinite(px) && px > 0) return Math.round(px);
            } catch (_) {}
            return null;
        };
        // 优先用保存的 Range：字号应用后它指向新包裹的 span，加减号连续点击能持续以新值为基准；
        // 用户移动光标 / 拖选时 selectionchange 会刷新 _jnSel，所以同样实时跟随。
        if (node._jnSel) {
            const r = node._jnSel;
            const n = r.startContainer;
            const px = pick(n && n.nodeType === 3 ? n.parentElement : n);
            if (px != null) return px;
        }
        const sel = window.getSelection();
        if (sel && sel.rangeCount) {
            const n = sel.isCollapsed ? sel.focusNode : sel.anchorNode;
            const px = pick(n && n.nodeType === 3 ? n.parentElement : n);
            if (px != null) return px;
        }
        return Number(s.fontSize) || 22;
    }
    /* 读取光标 / 选区所在文字的实际行距（倍数）。
       优先 inline line-height（含文本框自带），再读 computed 换算成倍数，最后回落全局。
       与字号同理：行距框数字跟着光标走，粘贴来的 1.5 要显示 1.5，不能永远显示默认 1。 */
    function caretLineHeight() {
        const host = getEditable(node);
        const nums = [1, 1.15, 1.3, 1.5, 1.8, 2, 2.5];
        const pick = (elm) => {
            if (!elm || !host?.contains(elm)) return null;
            let cur = elm;
            while (cur && cur !== host) {
                const inline = parseFloat(cur.style?.lineHeight);
                if (Number.isFinite(inline) && inline > 0) return inline;
                cur = cur.parentElement;
            }
            try {
                const cs = getComputedStyle(elm);
                const fs = parseFloat(cs.fontSize), lh = parseFloat(cs.lineHeight);
                if (Number.isFinite(fs) && fs > 0 && Number.isFinite(lh) && lh > 0) {
                    return +(lh / fs).toFixed(2);
                }
            } catch (_) {}
            return null;
        };
        let v = null;
        if (node._jnSel && !node._jnFsApplying) {
            const r = node._jnSel;
            const n = r.startContainer;
            v = pick(n && n.nodeType === 3 ? n.parentElement : n);
        }
        if (v == null) {
            const sel = window.getSelection();
            if (sel && sel.rangeCount) {
                const n = sel.isCollapsed ? sel.focusNode : sel.anchorNode;
                v = pick(n && n.nodeType === 3 ? n.parentElement : n);
            }
        }
        if (v == null) v = Number(s.lineHeight) || 1;
        // 吸附到下拉选项，避免显示 1.499999 这类浮点尾数
        return nums.reduce((best, x) => Math.abs(x - v) < Math.abs(best - v) ? x : best, nums[0]);
    }
    function applyFontSize(px) {
        s.fontSize = px; applyState(node); persist(node);
        // Suppress：应用后 wrapSavedSelection 把 _jnSel 指向新 span，
        // 紧随其后的 selectionchange 若覆盖回去，字号框会读回旧值、连续加减基准错乱。
        node._jnFsApplying = true;
        try { wrapSavedSelection("font-size", px + "px"); }
        finally { setTimeout(() => { node._jnFsApplying = false; }, 0); }
    }
    /* 字号输入框持有焦点，不能把焦点抢回正文；直接对保存的 Range 做 DOM 包裹。
       包裹前先剥掉选区内已有的 font-size，反复改字号只会有一层 span，不留旧值。 */
    function wrapSavedSelection(prop, value) {
        const host = getEditable(node);
        const r = node._jnSel;
        if (!host || !r || r.collapsed || !host.contains(r.commonAncestorContainer)) return false;
        // 选区内容若已被单个 font-size span 完整包裹（连续加减号场景），直接改该 span，
        // 不再套新层，避免每次加减都嵌一层 span。
        const common = r.commonAncestorContainer;
        const wrapEl = common?.nodeType === 3 ? common.parentElement : common;
        const only = (x) => {
            const kids = Array.from(x?.childNodes || []).filter((n) => n.nodeType !== 3 || n.textContent.trim());
            return kids.length === 1 ? kids[0] : null;
        };
        if (wrapEl && wrapEl !== host && wrapEl.nodeType === 1 &&
            /^\s*font-size\s*:/i.test(wrapEl.getAttribute("style") || "") &&
            only(wrapEl)?.nodeType === 3 &&
            r.toString().trim() === wrapEl.textContent.trim()) {
            wrapEl.style.setProperty(prop, value);
            stateOf(node).html = collectHTML(node);
            persist(node);
            return true;
        }
        let frag;
        try { frag = r.extractContents(); } catch (_) { return false; }
        if (!frag.hasChildNodes()) return false;
        const strip = (x) => {
            const css = String(x.getAttribute("style") || "").split(";").map((p) => p.trim()).filter((p) => {
                return p && !new RegExp("^\\s*" + prop + "\\s*:", "i").test(p);
            }).join("; ");
            if (css) x.setAttribute("style", css); else x.removeAttribute("style");
        };
        if (frag.nodeType === 1 && frag.hasAttribute?.("style")) strip(frag);
        frag.querySelectorAll?.("[style]").forEach(strip);
        const span = document.createElement("span");
        span.style.setProperty(prop, value);
        span.appendChild(frag);
        try { r.insertNode(span); } catch (_) { return false; }
        const nr = document.createRange(); nr.selectNodeContents(span);
        node._jnSel = nr;
        // 焦点不在字号输入框时（加减号 / 字体等按钮），把真实选区也移到新 span，
        // 使后续 selectionchange 覆盖 _jnSel 时读到的是新字号，连续加减基准才持续累加。
        // 字号输入框持有焦点时不抢焦点，_jnSel 由应用标志保护。
        const inp = bar.querySelector("input.jn-tb-input");
        if (document.activeElement !== inp) {
            try {
                const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(nr.cloneRange());
            } catch (_) {}
        }
        stateOf(node).html = collectHTML(node);
        persist(node);
        return true;
    }
    function applyFontFamily(fam) {
        wrapSelection("font-family", String(fam).replace(/"/g, "'"));
    }
    function applySpacing(n, key, val) {
        // 用保存的 Range 判断目标：点下拉时焦点在 select 上，实时 selection 已丢，
        // 必须靠 _jnSel 才能知道用户是在改正文还是某个文本框。
        let anchor = n._jnSel?.startContainer || null;
        if (anchor && anchor.nodeType === 3) anchor = anchor.parentElement;
        const sel = window.getSelection();
        if (!anchor && sel?.anchorNode) {
            anchor = sel.anchorNode.nodeType === 3 ? sel.anchorNode.parentElement : sel.anchorNode;
        }
        const target = anchor?.closest?.(".jn-tbox") || null;
        if (target) {
            setLineHeight(target, val);
            // 框内子元素自带的 inline line-height 会盖住框设置，逐一剥离让新行距生效
            target.querySelectorAll("[style]").forEach((x) => stripCssProp(x, "line-height"));
        } else {
            stateOf(n)[key] = val;
            applyState(n);
            // 正文同理：段落自带 inline line-height 会盖住全局，改行距时一并剥离
            // 跳过文本框内部：它们继承宿主行距，不需要单独剥。
            const host = getEditable(n);
            host?.querySelectorAll("[style]").forEach((x) => {
                if (x.closest(".jn-tbox")) return;
                const r = n._jnSel;
                if (!r || r.collapsed || !host.contains(r.commonAncestorContainer) || r.intersectsNode(x)) {
                    stripCssProp(x, "line-height");
                }
            });
        }
        persist(n); saveSel(n);
    }
    const setLineHeight = (elm, val) => { elm.style.lineHeight = String(val); };
    const stripCssProp = (elm, prop) => {
        const css = String(elm.getAttribute("style") || "").split(";").map((p) => p.trim())
            .filter((p) => p && !new RegExp("^\\s*" + prop + "\\s*:", "i").test(p)).join("; ");
        if (css) elm.setAttribute("style", css); else elm.removeAttribute("style");
    };
    function applyAlign(n, al) {
        const s = stateOf(n);
        s.textAlign = al;
        applyState(n);   // 全局默认 + 所有现有文本框
        // 对当前编辑目标再写一次 inline，覆盖选区内自带的 text-align
        const host = getEditable(n);
        const sel = window.getSelection();
        let anchor = sel?.anchorNode || n._jnSel?.startContainer;
        if (anchor && anchor.nodeType === 3) anchor = anchor.parentElement;
        const box = anchor?.closest?.(".jn-tbox");
        if (box) {
            box.style.textAlign = al;
            box.style.textAlignLast = al === "justify" ? "justify" : "";
            box.querySelectorAll("[style]").forEach((x) => stripCssProp(x, "text-align"));
            box.querySelectorAll("[style]").forEach((x) => stripCssProp(x, "text-align-last"));
        } else if (host) {
            // 正文：选区覆盖到的段落清除旧对齐，让宿主全局对齐生效。
            // 跳过 .jn-tbox 内部：文本框对齐由 applyState 统一设置，不能被正文清理误剥。
            const r = n._jnSel;
            host.querySelectorAll("[style]").forEach((x) => {
                if (x.closest(".jn-tbox")) return;
                try {
                    if (!r || r.collapsed || !host.contains(r.commonAncestorContainer) || r.intersectsNode(x)) {
                        stripCssProp(x, "text-align");
                        stripCssProp(x, "text-align-last");
                    }
                } catch (_) {}
            });
        }
        stateOf(n).html = collectHTML(n);
        persist(n); saveSel(n); updateOn();
    }
}
/* 字号 / 行距 / 对齐要作用于当前光标所在的编辑目标：正文或元素块内的文本框。
   块已移到独立覆盖层，不能再用正文容器判断选区归属。 */
function getEditable(node) {
    const st = node?._jn; if (!st) return null;
    // 优先用保存的选区：点工具栏后实时选区可能落在输入框上，会误判成正文
    let anchor = node._jnSel?.startContainer || null;
    if (!anchor) anchor = window.getSelection()?.anchorNode;
    if (anchor && anchor.nodeType === 3) anchor = anchor.parentElement;
    return anchor?.closest?.(".jn-tbox") || st.html;
}

/* ==================== 设置面板 ==================== */
let panelNode = null;
function closePanel() {
    if (window._jnPanel) { window._jnPanel.remove(); window._jnPanel = null; }
    panelNode = null;
}
function openSettings(node, anchorRect, focusSection) {
    closePanel();
    const s = stateOf(node);
    const panel = el("div", "jn-panel"); panel.style.width = "280px";
    const bar = el("div", "jn-panel-bar", "灵感便签 · 设置");
    const close = el("span", "jn-panel-close", "×"); bar.appendChild(close);
    const body = el("div", "jn-panel-body");
    panel.append(bar, body); document.body.appendChild(panel);
    window._jnPanel = panel; panelNode = node;

    const slider = (label, key, min, max, step, fmt) => {
        const row = el("div", "jn-row");
        const head = el("div", "jn-head"); head.appendChild(el("span", "", label));
        const val = el("span", "jn-val", fmt ? fmt(s[key]) : String(s[key])); head.appendChild(val); row.appendChild(head);
        const r = el("input"); r.type = "range"; r.min = min; r.max = max; r.step = step; r.value = s[key];
        r.addEventListener("input", () => {
            s[key] = +r.value; val.textContent = fmt ? fmt(s[key]) : String(s[key]);
            applyState(node); persist(node);
        });
        row.appendChild(r); body.appendChild(row); return row;
    };
    const colorRow = (label, key, onClear) => {
        const row = el("div", "jn-row");
        row.appendChild(el("div", "jn-head")).appendChild(el("span", "", label));
        const line = el("div", "jn-colorline");
        const b = el("button", "jn-colorbtn"); b.type = "button"; b.title = "选择" + label;
        const chip = el("span", "jn-colorchip"); b.appendChild(chip);
        const hex = el("input", "jn-hex"); hex.type = "text"; hex.maxLength = 7; hex.placeholder = "#RRGGBB";
        const sync = (c) => { const v = normalizeHex(c); chip.style.background = v; hex.value = v; s[key] = v; applyState(node); persist(node); };
        sync(s[key]);
        const applyHex = (resetInvalid) => {
            const v = validHex(hex.value);
            if (v) sync(v);
            else if (resetInvalid) hex.value = normalizeHex(s[key]);
        };
        hex.addEventListener("input", () => applyHex(false));
        hex.addEventListener("change", () => applyHex(true));
        hex.addEventListener("keydown", (e) => {
            e.stopPropagation();
            if (e.key === "Enter") { applyHex(true); hex.blur(); }
        });
        b.addEventListener("click", (e) => {
            e.stopPropagation();
            openColorPop(b.getBoundingClientRect(), label, s[key], (c) => sync(c),
                onClear ? () => { onClear(); sync(s[key]); } : null);
        });
        line.append(b, hex); row.appendChild(line); body.appendChild(row); return row;
    };
    const check = (label, key, onChange) => {
        const row = el("div", "jn-row");
        const lab = el("label", "jn-head"); lab.appendChild(el("span", "", label));
        const cb = el("input"); cb.type = "checkbox"; cb.checked = !!s[key];
        cb.addEventListener("change", () => { s[key] = cb.checked; applyState(node); persist(node); onChange?.(cb.checked, cb); });
        lab.appendChild(cb); row.appendChild(lab); body.appendChild(row); return row;
    };

    body.appendChild(el("div", "jn-hint", "背景卡片"));
    check("显示背景卡片/外框", "showBorder");
    const bgColorRow = colorRow("卡片背景色 / 渐变起点色", "bgColor");
    const gradCheck = check("启用渐变", "gradient", (on, cb) => {
        if (on) { gradAngleRow.hidden = false; gradColorRow.hidden = false; }
        else { gradAngleRow.hidden = true; gradColorRow.hidden = true; }
    });
    const gradAngleRow = slider("渐变角度", "gradientAngle", 0, 360, 5, (v) => v + "°");
    const gradColorRow = colorRow("渐变终点色", "bgGradientColor");
    if (!s.gradient) { gradAngleRow.hidden = true; gradColorRow.hidden = true; }
    slider("背景不透明度（透出画布）", "bgOpacity", 0, 100, 1, (v) => v + "%");

    body.appendChild(el("div", "jn-hint", "外框"));
    colorRow("外框颜色", "borderColor");
    slider("外框粗细", "borderWidth", 0, 8, 1, (v) => v + "px");
    slider("外框不透明度", "borderOpacity", 0, 100, 1, (v) => v + "%");
    body.appendChild(el("div", "jn-hint", "边框箭头（贴边三角形，可在画布上直接拖动滑到四边）"));
    const arrowCheck = check("显示边框箭头", "borderArrow");
    const arrowSizeRow = slider("箭头尺寸", "arrowSize", 8, 96, 1, (v) => v + "px");
    if (!s.borderArrow) arrowSizeRow.hidden = true;
    arrowCheck.querySelector("input").addEventListener("change", (e) => { arrowSizeRow.hidden = !e.target.checked; });

    body.appendChild(el("div", "jn-hint", "其他"));
    slider("内边距", "padding", 4, 40, 1, (v) => v + "px");
    slider("圆角", "radius", 0, 40, 1, (v) => v + "px");
    colorRow("默认字色", "fontColor");

    const pw = 280;
    let left, top;
    if (anchorRect) {
        left = anchorRect.right + 8; top = anchorRect.top - 20;
        if (left + pw > innerWidth - 8) left = anchorRect.left - pw - 8;
    } else { left = innerWidth / 2 - pw / 2; top = innerHeight / 2 - 240; }
    left = Math.max(8, Math.min(left, innerWidth - pw - 8));
    top = Math.max(8, Math.min(top, innerHeight - 200));
    panel.style.left = left + "px"; panel.style.top = top + "px";
    if (focusSection === "gradient") (s.gradient ? gradColorRow : bgColorRow).scrollIntoView?.({ block: "center" });

    close.addEventListener("click", closePanel);
    let drag = null;
    bar.addEventListener("pointerdown", (e) => {
        drag = { x: e.clientX, y: e.clientY, l: panel.offsetLeft, t: panel.offsetTop };
        bar.setPointerCapture(e.pointerId);
    });
    bar.addEventListener("pointermove", (e) => {
        if (!drag) return;
        panel.style.left = Math.max(0, drag.l + (e.clientX - drag.x)) + "px";
        panel.style.top = Math.max(0, drag.t + (e.clientY - drag.y)) + "px";
    });
    bar.addEventListener("pointerup", () => { drag = null; });
    setTimeout(() => {
        const outside = (e) => { if (!panel.contains(e.target) && !colorPop?.contains(e.target)) { closePanel(); document.removeEventListener("pointerdown", outside, true); } };
        document.addEventListener("pointerdown", outside, true);
    }, 0);
}

/* ==================== 边框箭头（等腰直角三角形贴边滑动） ==================== */
/* 直角顶点朝外、斜边贴卡片边框；沿边滑动，两端避开圆角。
   短边 = size（直角顶点到斜边的距离，即朝外高度），长边 = 2*size（沿边宽度）。
   "不进边框内" = 本体不侵入卡片内容区；"不离开边框" = 斜边始终贴边。 */
function arrowRange(len, radius, span) {
    const lo = Math.min(radius + 2, len / 2);
    const hi = Math.max(lo, len - radius - span - 2);
    return hi >= lo ? { lo, hi } : { lo: Math.max(0, (len - span) / 2), hi: Math.max(0, (len - span) / 2) };
}
function layoutArrow(node) {
    const st = node?._jn, s = stateOf(node);
    const a = st?.arrow, back = st?.arrowBack, fill = st?.arrowFill, line = st?.arrowLine, poly = st?.arrowPoly;
    if (!a || !back || !fill || !line || !poly) return;
    const show = !!s.borderArrow && !!s.showBorder && (s.borderWidth > 0);
    if (!show) {
        a.style.display = "none"; back.style.display = "none";
        return;
    }
    const W = st.root.clientWidth, H = st.root.clientHeight;
    if (!W || !H) {
        // DOM widget 尚未布局完成（工作流恢复时常见），此时不要永久藏掉箭头；
        // onConfigure / onAdded 的定时器会在布局完成后重算。
        return;
    }
    a.style.display = "block"; back.style.display = "block";
    const bw = Math.max(0, Number(s.borderWidth) || 0);
    const radius = Math.max(0, Math.min(s.radius || 0, Math.floor(Math.min(W, H) / 2)));
    const size = Math.max(8, Math.min(96, Number(s.arrowSize) || 24));
    const span = size * 2; // 等腰直角三角形：斜边长 = 2 × 朝外高度
    const edge = ["top", "right", "bottom", "left"].includes(s.arrowEdge) ? s.arrowEdge : "top";
    const t = Math.max(0, Math.min(1, Number(s.arrowT ?? 0.5)));
    // 底边压进到边框内侧 1px：盖住整条边框，任意缩放倍数都不露缝
    const seat = bw + 1;
    // 描边层的斜接尖角会伸出三角形外接盒，裁切只收卡片内侧那一边，
    // 外侧给负值放开，否则顶点处会被裁成平口、两腰看起来断开。
    const outer = -(size + 4 * bw + 8);
    let left = 0, top = 0, w = size, h = size, clip = "", path = "", backClip = "";
    if (edge === "top" || edge === "bottom") {
        const { lo, hi } = arrowRange(W, radius, span);
        left = lo + t * (hi - lo);
        w = span;
        if (edge === "top") {
            top = seat - size; clip = "polygon(50% 0,100% 100%,0 100%)";
            path = `M 0,${size} L ${size},0 L ${span},${size}`;
            backClip = `inset(${outer}px 0 ${seat}px 0)`;
        } else {
            top = H - seat; clip = "polygon(0 0,100% 0,50% 100%)";
            path = `M 0,0 L ${size},${size} L ${span},0`;
            backClip = `inset(${seat}px 0 ${outer}px 0)`;
        }
    } else {
        const { lo, hi } = arrowRange(H, radius, span);
        top = lo + t * (hi - lo);
        h = span;
        if (edge === "left") {
            left = seat - size; clip = "polygon(0 50%,100% 0,100% 100%)";
            path = `M ${size},0 L 0,${size} L ${size},${span}`;
            backClip = `inset(0 ${seat}px 0 ${outer}px)`;
        } else {
            left = W - seat; clip = "polygon(0 0,0 100%,100% 50%)";
            path = `M 0,0 L ${size},${size} L 0,${span}`;
            backClip = `inset(0 ${outer}px 0 ${seat}px)`;
        }
    }
    const px = (v) => (Math.round(v * 100) / 100) + "px";
    for (const e of [a, back]) {
        e.style.left = px(left); e.style.top = px(top);
        e.style.width = w + "px"; e.style.height = h + "px";
        e.dataset.edge = edge;
    }
    // 后端描边层只裁卡片内侧：底边和斜接帽藏到便签背面，外侧顶点尖角保留
    back.style.clipPath = backClip;
    fill.style.clipPath = clip;
    // 与卡片背景层共用同一着色：以背景层尺寸为画布、按箭头偏移取景，
    // 渐变在箭头处显示的就是同一位置的颜色，沿边拖动时颜色连续无缝。
    const bgW = Math.max(1, W - 2 * bw), bgH = Math.max(1, H - 2 * bw);
    if (s.gradient) {
        fill.style.backgroundImage = `linear-gradient(${s.gradientAngle || 135}deg, ${s.bgColor} 0%, ${s.bgGradientColor} 100%)`;
        fill.style.backgroundSize = (bgW + 2 * ARROW_BG_PAD) + "px " + (bgH + 2 * ARROW_BG_PAD) + "px";
        // 箭头在卡片外，直接映射回同一张扩展画布：与背景板接缝处颜色完全连续
        fill.style.backgroundPosition = (bw - left - ARROW_BG_PAD) + "px " + (bw - top - ARROW_BG_PAD) + "px";
        fill.style.backgroundColor = "transparent";
    } else {
        fill.style.backgroundImage = "none";
        fill.style.backgroundSize = "";
        fill.style.backgroundPosition = "";
        fill.style.backgroundColor = s.bgColor;
    }
    fill.style.opacity = String((s.bgOpacity ?? 100) / 100);
    // 描边层只画两条斜边；内侧一半被前端填充盖住，故取 2×边框宽，露出的外侧正好等于边框粗细
    line.setAttribute("viewBox", `0 0 ${w} ${h}`);
    poly.setAttribute("d", path);
    poly.setAttribute("stroke", hexA(s.borderColor, s.borderOpacity / 100));
    poly.setAttribute("stroke-width", String(2 * bw));
}
function installArrowDrag(node) {
    const st = node?._jn, a = st?.arrow; if (!a || a._jnDragBound) return;
    a._jnDragBound = true;
    let drag = null;
    // 当前边带粘性：只有鼠标明显跑到另一侧才换边，避免小节点/高缩放下沿边拖动时乱跳
    const nearest = (mx, my, cur, W, H, stick) => {
        const ds = [
            { edge: "top", d: my }, { edge: "bottom", d: H - my },
            { edge: "left", d: mx }, { edge: "right", d: W - mx },
        ];
        for (const o of ds) if (o.edge === cur) o.d -= stick;
        ds.sort((p, q) => p.d - q.d);
        return ds[0].edge;
    };
    a.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;
        e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
        drag = { pid: e.pointerId };
    }, true);
    const move = (e) => {
        if (!drag || e.pointerId !== drag.pid) return;
        e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
        const rect = st.root.getBoundingClientRect();
        const W = st.root.clientWidth || 1, H = st.root.clientHeight || 1;
        // getBoundingClientRect 是缩放后的屏幕像素，先归一回节点本地坐标，
        // 否则节点小 + 画布放大时鼠标还没到右边，右边距离就先变成 0 而误吸附。
        const mx = (e.clientX - rect.left) * W / (rect.width || W);
        const my = (e.clientY - rect.top) * H / (rect.height || H);
        const s = stateOf(node);
        const size = Math.max(8, Math.min(96, Number(s.arrowSize) || 24));
        const span = size * 2;
        const edge = nearest(mx, my, s.arrowEdge, W, H, Math.max(28, size));
        const radius = Math.max(0, Math.min(s.radius || 0, Math.floor(Math.min(W, H) / 2)));
        const rg = (edge === "top" || edge === "bottom") ? arrowRange(W, radius, span) : arrowRange(H, radius, span);
        const along = (edge === "top" || edge === "bottom") ? mx : my;
        s.arrowEdge = edge;
        s.arrowT = rg.hi > rg.lo ? Math.max(0, Math.min(1, (along - rg.lo - span / 2) / (rg.hi - rg.lo))) : 0.5;
        layoutArrow(node); persist(node);
    };
    const end = (e) => {
        if (!drag || (e && e.pointerId !== drag.pid)) return;
        drag = null;
        persist(node);
    };
    document.addEventListener("pointermove", move, true);
    document.addEventListener("pointerup", end, true);
    document.addEventListener("pointercancel", end, true);
}

/* ==================== 应用状态到 DOM ==================== */
function applyState(node) {
    const st = node._jn; if (!st) return;
    const s = stateOf(node);
    const plain = !s.showBorder;
    st.root.classList.toggle("jn-plain", plain);
    const root = st.root.style;
    root.setProperty("--jn-bg", s.bgColor);
    root.setProperty("--jn-bg2", s.bgGradientColor);
    root.setProperty("--jn-fg", s.fontColor);
    root.setProperty("--jn-font", s.fontFamily || FONT_STACK);
    root.setProperty("--jn-fs", s.fontSize || 22);
    root.setProperty("--jn-lh", s.lineHeight ?? 1);
    root.setProperty("--jn-ls", (s.letterSpacing || 0) + "px");
    root.setProperty("--jn-align", s.textAlign || "left");
    root.setProperty("--jn-pad", plain ? "4px" : (s.padding ?? 16) + "px");
    root.setProperty("--jn-radius", (s.radius ?? 14) + "px");
    // 背景层：渐变开 = 角度渐变双色；关 = 纯卡片背景色（不再被渐变强制取代）
    const bg = st.bg;
    if (bg) {
        bg.style.backgroundImage = s.gradient
            ? `linear-gradient(${s.gradientAngle || 135}deg, ${s.bgColor} 0%, ${s.bgGradientColor} 100%)`
            : "none";
        // 渐变画布四周外扩，包含箭头区域；箭头按同一张画布取景，接缝颜色连续
        bg.style.backgroundSize = `calc(100% + ${2 * ARROW_BG_PAD}px) calc(100% + ${2 * ARROW_BG_PAD}px)`;
        bg.style.backgroundPosition = `${-ARROW_BG_PAD}px ${-ARROW_BG_PAD}px`;
        bg.style.backgroundColor = s.gradient ? "transparent" : s.bgColor;
        bg.style.opacity = plain ? "0" : String((s.bgOpacity ?? 100) / 100);
    }
    const card = st.card;
    const borderOn = !!s.showBorder && (s.borderWidth > 0);
    card.style.border = borderOn ? `${s.borderWidth}px solid ${hexA(s.borderColor, s.borderOpacity / 100)}` : "0px solid transparent";
    st.html.style.fontFamily = s.fontFamily || FONT_STACK;
    st.html.style.fontSize = (s.fontSize || 22) + "px";
    st.html.style.textAlign = s.textAlign || "left";
    st.html.style.textAlignLast = s.textAlign === "justify" ? "justify" : "";
    st.html.style.lineHeight = String(s.lineHeight ?? 1);
    st.html.style.letterSpacing = (s.letterSpacing || 0) + "px";
    st.html.style.padding = plain ? "4px" : (s.padding ?? 16) + "px";
    // 文本框跟随对齐设置；等宽时最后一行也撑满框宽
    st.blocksLayer.querySelectorAll(".jn-tbox").forEach((tb) => {
        tb.style.textAlign = s.textAlign || "left";
        tb.style.textAlignLast = s.textAlign === "justify" ? "justify" : "";
    });
    layoutArrow(node);
}

/* ==================== 指针桥接 ==================== */
const jnPointerInit = (e) => ({
    bubbles: true, cancelable: true, composed: true,
    pointerId: e.pointerId, pointerType: e.pointerType, isPrimary: e.isPrimary,
    width: e.width, height: e.height, pressure: e.pressure,
    tangentialPressure: e.tangentialPressure, tiltX: e.tiltX, tiltY: e.tiltY, twist: e.twist,
    button: e.button, buttons: e.buttons, clientX: e.clientX, clientY: e.clientY,
    screenX: e.screenX, screenY: e.screenY, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey,
    altKey: e.altKey, metaKey: e.metaKey,
});
function jnSendPointer(root, type, src, widget, nodeDrag) {
    const vueNode = root.closest(".lg-node");
    const target = vueNode || app.canvas?.canvas;
    if (!target) return;
    const wasHidden = widget?.hidden;
    if (!vueNode && nodeDrag && type === "pointerdown" && widget) widget.hidden = true;
    try { target.dispatchEvent(new PointerEvent(type, jnPointerInit(src))); }
    finally { if (!vueNode && nodeDrag && type === "pointerdown" && widget) widget.hidden = wasHidden; }
}
function installPointerBridge(root, getWidget) {
    let active = null;
    root.addEventListener("wheel", (e) => {
        const node = getWidget()?.node;
        const editing = node?._jn?.html?.contentEditable === "true";
        if (editing) {
            const tbox = e.target.closest?.(".jn-tbox");
            if (tbox || e.target.closest?.(".jn-html")) {
                const body = tbox || node._jn.html;
                const atTop = body.scrollTop <= 0, atBottom = body.scrollTop + body.clientHeight >= body.scrollHeight - 1;
                if (!(e.deltaY > 0 && atBottom) && !(e.deltaY < 0 && atTop) && body.scrollHeight > body.clientHeight + 1) return;
            }
        }
        if (!app.canvas?.processMouseWheel) return;
        e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
        try { app.canvas.adjustMouseEvent?.(e); app.canvas.processMouseWheel(e); } catch (_) {}
    }, { capture: true, passive: false });
    root.addEventListener("contextmenu", (e) => {
        const node = getWidget()?.node;
        const editing = node?._jn?.html?.contentEditable === "true";
        if (editing && e.target.closest(".jn-html")) return;
        e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
        try { app.canvas.adjustMouseEvent?.(e); app.canvas.processContextMenu?.(node, e); } catch (_) {}
    });
    root.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;
        const node = getWidget()?.node;
        const editing = node?._jn?.html?.contentEditable === "true";
        // 编辑态：块/控件不转发（块自己处理）；非编辑态：块也算拖动区，转发给画布移动便签
        const controlSel = "button,input,select,textarea,a,.jn-toolbar,.jn-gear,.jn-b-close,.jn-b-resize,.jn-arrow";
        const overControl = !!e.target.closest(editing ? controlSel + ",.jn-block,.jn-tbox" : controlSel);
        if (overControl) return;
        if (editing && e.target.closest(".jn-html")) return;
        // 多选组捕获：若本便签正与其他节点一起被选中，记下整组及各自起始坐标。
        // 画布原生 processSelect 在合成事件路径下会把选择集收敛成单项，导致内部拖动只动一颗；
        // 这里对多选组改为桥接自己按缩放换算整组移动，绕开那条清空选择的路径。
        let group = null;
        try {
            const sel = app.canvas?.selected_nodes || {};
            const ids = Object.keys(sel);
            if (node && sel[node.id] && ids.length > 1) {
                group = ids.map((id) => sel[id]).filter(Boolean)
                    .map((n) => ({ node: n, x: n.pos[0], y: n.pos[1] }));
            }
        } catch (_) {}
        active = { pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, down: jnPointerInit(e), started: false, moved: false, group };
        e.stopPropagation();
    }, true);
    root.addEventListener("pointermove", (e) => {
        if (!active || e.pointerId !== active.pointerId) return;
        const dx = e.clientX - active.startX, dy = e.clientY - active.startY;
        if (!active.moved && dx * dx + dy * dy > 9) active.moved = true;
        if (active.moved && !active.started) {
            active.started = true;
            try { root.setPointerCapture?.(e.pointerId); } catch (_) {}
            if (!active.group) jnSendPointer(root, "pointerdown", active.down, getWidget(), true);
        }
        if (active.started) {
            if (active.group) {
                // 整组按画布缩放换算位移，直接写回各节点坐标，保持原有选中集不变
                const scale = app.canvas?.ds?.scale || 1;
                const gx = dx / scale, gy = dy / scale;
                for (const m of active.group) {
                    m.node.pos[0] = m.x + gx;
                    m.node.pos[1] = m.y + gy;
                }
                try { app.graph?.setDirtyCanvas?.(true, true); } catch (_) {}
            } else {
                jnSendPointer(root, "pointermove", e, getWidget(), false);
            }
            e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
        }
    }, true);
    const finish = (e) => {
        if (!active || e.pointerId !== active.pointerId) return;
        const a = active; active = null;
        if (a.started) {
            if (!a.group) jnSendPointer(root, e.type === "pointercancel" ? "pointercancel" : "pointerup", e, getWidget(), false);
            e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
            try { root.releasePointerCapture?.(e.pointerId); } catch (_) {}
        }
    };
    root.addEventListener("pointerup", finish, true);
    root.addEventListener("pointercancel", finish, true);
}

/* ==================== 主体 ==================== */
function createBody(node) {
    if (node._removed) return node._jn;
    if (node._jn?.toolbar?.isConnected) {
        if ((node.widgets || []).some(w => w === node._jn.widget)) return node._jn;
        const w = (node.widgets || []).find(w => w?.type === "jn_note_view");
        if (w) { node._jn.widget = w; return node._jn; }
    }
    try { node._jn?.toolbar?.remove(); } catch (_) {}
    addStyles();
    stateOf(node);
    const root = el("div", "jn-root");
    root.dataset.mode = "display"; root.tabIndex = -1;
    const card = el("div", "jn-card");
    const bg = el("div", "jn-bg");
    const html = el("div", "jn-html"); html.contentEditable = "false";
    const blocksLayer = el("div", "jn-blocks"); blocksLayer.tabIndex = -1;
    const gear = el("button", "jn-gear"); gear.type = "button"; gear.title = "便签设置";
    gear.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 8.9 19.4a1.7 1.7 0 0 0-1.87.34l-.06-.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.54 15a1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.54a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 1 1 4 0v.09A1.7 1.7 0 0 0 15.1 4.6a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.46 9c.2.4.6.66 1.03.66H21a2 2 0 1 1 0 4h-.09A1.7 1.7 0 0 0 19.4 15z"/></svg>';
    const edit = el("button", "jn-edit"); edit.type = "button"; edit.title = "编辑便签文本";
    edit.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4z"/></svg>';
    const toolbar = el("div", "jn-toolbar"); toolbar.hidden = true;
    document.body.appendChild(toolbar);
    card.append(bg, html, blocksLayer);
    const arrowBack = el("div", "jn-arrow-back");
    const arrow = el("div", "jn-arrow");
    const arrowFill = el("div", "jn-arrow-fill"); arrowFill.title = "拖动可沿边框移动";
    const arrowLine = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    arrowLine.setAttribute("class", "jn-arrow-line");
    const arrowPoly = document.createElementNS("http://www.w3.org/2000/svg", "path");
    arrowPoly.setAttribute("fill", "none");
    arrowPoly.setAttribute("stroke-linejoin", "miter");
    arrowLine.appendChild(arrowPoly);
    arrowBack.appendChild(arrowLine);
    arrow.appendChild(arrowFill);
    root.append(card, arrowBack, arrow, edit, gear);
    buildToolbar(node, toolbar);
    html.addEventListener("dblclick", (e) => {
        // 非编辑态：双击任何位置一律先激活便签编辑；编辑态下块内双击交给块逻辑
        if (html.contentEditable === "true" && e.target.closest(".jn-block")) return;
        e.stopPropagation(); enterEdit(node);
    });
    // 块在独立层：非编辑态双击块同样先进入便签编辑，编辑态交给块的双击逻辑
    blocksLayer.addEventListener("dblclick", (e) => {
        if (html.contentEditable === "true") return;
        e.stopPropagation(); enterEdit(node);
    });
    html.addEventListener("mouseover", (e) => onHtmlHover(node, e));
    root.addEventListener("click", (e) => {
        if (e.target.closest(".jn-toolbar,.jn-gear,button,input,select,a,.jn-block")) return;
        if (node._jn?.html?.contentEditable !== "true") activateNode(node);
    });
    html.addEventListener("input", () => {
        if (html.contentEditable === "true") { stateOf(node).html = collectHTML(node); persist(node); }
    });
    const onSaveKey = (e) => {
        if (e.key === "Escape") { e.preventDefault(); saveEdit(node); }
        if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); saveEdit(node); }
    };
    html.addEventListener("keydown", onSaveKey);
    blocksLayer.addEventListener("keydown", onSaveKey);
    gear.addEventListener("click", (e) => { e.stopPropagation(); openSettings(node, gear.getBoundingClientRect()); });
    edit.addEventListener("click", (e) => { e.stopPropagation(); activateNode(node); enterEdit(node); });
    // ComfyUI 1.59.x：右侧属性面板把面板宽度写进共享 widget.width，画布 DOM widget 跟着被挤。
    // 守卫吞掉面板写入，宽度恒回节点宽（与未选中时的官方行为一致）。
    const guardDomW = (x) => {
      try { Object.defineProperty(x, "width", { get: () => node.size[0], set() {}, configurable: true, enumerable: true }); } catch (e) {}
      return x;
    };
    const widget = guardDomW(node.addDOMWidget("jn_note", "jn_note_view", root, {
        serialize: false, hideOnZoom: false, getMinHeight: () => 0,
        surfaces: { canvas: "shown", vueNode: "shown", panel: "never" },
    }), node);
    if (widget?.visibility?.surfaces) {
        widget.visibility.surfaces.canvas = "shown";
        widget.visibility.surfaces.vueNode = "shown";
        widget.visibility.surfaces.panel = "never";
    }
    widget.serialize = false;
    widget.options ??= {};
    widget.options.minNodeSize = [MIN_W, MIN_H];
    installPointerBridge(root, () => widget);
    const st = { node, root, card, bg, html, blocksLayer, arrow, arrowBack, arrowFill, arrowLine, arrowPoly, toolbar, edit, gear, widget, updateToolbarOn: null };
    node._jn = st;
    st.updateToolbarOn = node._jnUpdateOn;
    installBlockInteractions(node);
    installArrowDrag(node);
    hydrateContent(node);
    applyState(node);
    return st;
}

/* ==================== 拖线菜单置顶 ==================== */
function installConnectionMenuEntry(canvas) {
    const proto = canvas?.constructor?.prototype || globalThis.LGraphCanvas?.prototype || globalThis.LiteGraph?.LGraphCanvas?.prototype;
    if (!proto || typeof proto.showConnectionMenu !== "function" || proto._jnConnMenu) return;
    const original = proto.showConnectionMenu;
    proto.showConnectionMenu = function (options) {
        const lg = globalThis.LiteGraph;
        const src = options?.nodeFrom, from = options?.slotFrom;
        const slot = typeof from === "object" ? from
            : typeof from === "number" ? src?.outputs?.[from]
            : typeof from === "string" ? src?.outputs?.[src.findOutputSlot(from)] : null;
        if (!src || !slot || !lg?.slot_types_default_out) return original.apply(this, arguments);
        const type = slot.type === lg.EVENT ? "_event_" : slot.type;
        const defs = lg.slot_types_default_out, cur = defs[type];
        const entries = (Array.isArray(cur) ? cur : cur ? [cur] : []).filter((x) => (typeof x === "string" ? x : x.node) !== NODE_TYPE);
        entries.unshift(NODE_TYPE); defs[type] = entries;
        const menu = original.call(this, { ...options, slotFrom: slot });
        const first = menu?.root?.firstElementChild;
        if (first?.value === NODE_TYPE) first.textContent = MENU_LABEL;
        return menu;
    };
    proto._jnConnMenu = true;
}

/* ==================== 注册 ==================== */
app.registerExtension({
    name: "josia.nodes.idea_note",
    async setup() {
        installConnectionMenuEntry(app.canvas);
        document.addEventListener("pointerdown", (e) => {
            if (!editingNode) return;
            const st = editingNode._jn;
            if (!st) return;
            if (st.root.contains(e.target)) return;
            if (st.toolbar.contains(e.target)) return;
            if (window._jnPanel?.contains(e.target)) return;
            if (blockPanel?.contains(e.target)) return;
            if (colorPop?.contains(e.target)) return;
            if (unlinkBtn?.contains(e.target)) return;
            saveEdit(editingNode, true);
        }, true);
    },
    async beforeRegisterNodeDef(nodeType, nodeData) {
        installConnectionMenuEntry(app.canvas);
        if (nodeData.name !== NODE_TYPE) return;
        try { nodeType.title_mode = globalThis.LiteGraph?.NO_TITLE ?? 1; } catch (_) { nodeType.title_mode = 1; }
        nodeType.collapsable = false;
        nodeType.prototype.drawBadges = function () {};
        const created = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            const r = created?.apply(this, arguments);
            this.flags = this.flags || {};
            this.resizable = true;
            this.properties ??= {};
            dedupeWidgets(this);
            createBody(this);
            dedupeWidgets(this);
            this.setSize([DEFAULT_W, DEFAULT_H]);
            applyNodeStyle(this);
            return r;
        };
        const configured = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function (info) {
            const r = configured?.apply(this, arguments);
            this.properties ??= {};
            if (info?.properties?.[UI_KEY]) {
                const defaults = defaultState();
                const incoming = info.properties[UI_KEY];
                this.properties[UI_KEY] = { ...defaults, ...incoming };
            }
            dedupeWidgets(this);
            const st = createBody(this);
            hydrateContent(this);
            applyState(this);
            let n = 0;
            this._jnCfgTimer = setInterval(() => {
                applyNodeStyle(this);
                const st = this._jn;
                if (st && st.root.clientWidth && st.root.clientHeight) layoutArrow(this);
                if (++n >= 12 || this._removed) { clearInterval(this._jnCfgTimer); this._jnCfgTimer = null; }
            }, 100);
            return r;
        };
        const added = nodeType.prototype.onAdded;
        nodeType.prototype.onAdded = function () {
            const r = added?.apply(this, arguments);
            dedupeWidgets(this);
            let n = 0;
            this._jnAddedTimer = setInterval(() => {
                applyNodeStyle(this);
                const st = this._jn;
                if (st && st.root.clientWidth && st.root.clientHeight) layoutArrow(this);
                if (++n >= 10 || this._removed) { clearInterval(this._jnAddedTimer); this._jnAddedTimer = null; }
            }, 80);
            return r;
        };
        const selected = nodeType.prototype.onSelected;
        nodeType.prototype.onSelected = function () {
            selected?.apply(this, arguments);
            if (this._jn) this._jn.root.classList.add("jn-active");
        };
        nodeType.prototype.onDrawForeground = function () {
            const st = this._jn; if (!st) return;
            if ((this.widgets?.length || 0) > 1) dedupeWidgets(this);
            const isSel = !!(app.canvas?.selected_nodes && app.canvas.selected_nodes[this.id]);
            const hasActive = st.root.classList.contains("jn-active");
            if (!isSel && hasActive && editingNode !== this) {
                st.root.classList.remove("jn-active");
                closePanel(); closeBlockPanel();
            } else if (isSel && !hasActive) {
                st.root.classList.add("jn-active");
            }
            if (editingNode === this) positionToolbar(this);
        };
        nodeType.prototype.computeSize = function () { return [MIN_W, MIN_H]; };
        nodeType.prototype.onResize = function (size) {
            if (!Array.isArray(size) || size.length < 2) return;
            this.size[0] = Math.max(MIN_W, size[0]);
            this.size[1] = Math.max(MIN_H, size[1]);
            syncScrollMode(this);
            layoutArrow(this);
            if (editingNode === this) positionToolbar(this);
        };
        const removed = nodeType.prototype.onRemoved;
        nodeType.prototype.onRemoved = function () {
            this._removed = true;
            if (editingNode === this) editingNode = null;
            if (this._jnCfgTimer) clearInterval(this._jnCfgTimer);
            if (this._jnAddedTimer) clearInterval(this._jnAddedTimer);
            closePanel(); closeBlockPanel(); hideUnlink(); closeColorPop(); removeNodeStyle(this);
            try { this._jn?.toolbar?.remove(); } catch (_) {}
            try { this._jn?.widget?.element?.remove(); } catch (_) {}
            const r = removed?.apply(this, arguments);
            this._jn = null;
            return r;
        };
    },
});

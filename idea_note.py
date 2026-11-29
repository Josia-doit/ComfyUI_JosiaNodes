"""Josia灵感便签 —— 画布上的无标题栏富文本便签节点。

设计要点：
- 零输入、零输出、不进执行队列：纯前端注释节点，后端只是一张空壳。
- 视觉效果由前端 canvas 自绘 + DOM 富文本编辑层完成：默认是一张深蓝绿渐变的
  圆角卡片（预览态，文本「双击编辑文本…」），无标题栏、无节点编号徽章；
  双击进入编辑态后浮现富文本工具条，点击节点外部退出编辑、隐藏工具条。
- 样式与富文本内容写入 node.properties[UI_KEY]，随工作流 JSON 一起保存与加载；
  图片 / 视频以 Base64 DataURL 内嵌，换机器不丢。
- 节点注册名沿用 JosiaIdeaNote，保证旧工作流引用不失效。
"""
import logging

NODE_TYPE = "JosiaIdeaNote"
NODE_DISPLAY_NAME = "Josia灵感便签"
UI_KEY = "josia_idea_note"

log = logging.getLogger(__name__)


class JosiaIdeaNote:
    """纯前端富文本便签节点的后端占位；不接收数据、不产出输出。"""

    NODE_CLASS = NODE_TYPE

    CATEGORY = "⚡️JosiaNodes"
    OUTPUT_NODE = False

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {}}

    RETURN_TYPES = ()
    RETURN_NAMES = ()
    FUNCTION = "execute"

    def execute(self):
        return ()


# 搜索 / Shift 拖线菜单别名
SEARCH_ALIASES = (
    "灵感便签", "便签", "富文本", "富文本便签", "悬浮便签", "文字", "文本注释",
    "注释", "标注", "备忘录", "Note", "Sticky Note", "Rich Note", "Memo",
)

NODE_CLASS_MAPPINGS = {NODE_TYPE: JosiaIdeaNote}
NODE_DISPLAY_NAME_MAPPINGS = {NODE_TYPE: NODE_DISPLAY_NAME}

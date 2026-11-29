"""
Josia ComfyUI 自定义节点集 - 总注册文件
规范：
1. 本地文件名：全小写（如encoder.py、image_comparer.py）
2. 代码内类名/注册名：带Josia（如JosiaEncoder、JosiaImageComparer）
3. 中文显示名：带Josia（如Josia文本编码、Josia图像对比）
包含节点（共 19 个）：文本编码、图像编码、多图加载、流量阀门、缓存清理、随机种子、图像对比、图像缩放、多组控制、单组控制、分组控制G、LoRA堆叠、模型加载、文本列表、文本保存、风格选择、媒体保存、加载Latent、灵感便签

统一节点分类：⚡️JosiaNodes（由 node_properties.NODE_CATEGORY 与各节点文件内的 CATEGORY 共同保证）。
"""
import os
import importlib.util
import sys

# ==================== 核心配置 ====================
NODE_PACKAGE_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, NODE_PACKAGE_DIR)  # 【关键修复】解决相对导入失败
WEB_DIRECTORY = os.path.join(NODE_PACKAGE_DIR, "web/js")

# ==================== 全局节点映射初始化 ====================
NODE_CLASS_MAPPINGS = {}
NODE_DISPLAY_NAME_MAPPINGS = {}

# ==================== 节点注册通用函数 ====================
def register_node(module_name, node_alias, display_name):
    try:
        module_file = os.path.join(NODE_PACKAGE_DIR, f"{module_name}.py")
        spec = importlib.util.spec_from_file_location(module_name, module_file)
        if spec is None or spec.loader is None:
            raise FileNotFoundError(f"模块 {module_name} 加载失败")
        
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        
        if hasattr(module, "NODE_CLASS_MAPPINGS"):
            if node_alias in module.NODE_CLASS_MAPPINGS:
                node_cls = module.NODE_CLASS_MAPPINGS[node_alias]
                # 归入节点库的「COMFY 节点」分区：前端按 ESSENTIALS_CATEGORY
                # 将节点判为 Essentials，与 CATEGORY 分类字符串无关。
                if not hasattr(node_cls, "ESSENTIALS_CATEGORY"):
                    node_cls.ESSENTIALS_CATEGORY = "Basics"
                NODE_CLASS_MAPPINGS[node_alias] = node_cls
                NODE_DISPLAY_NAME_MAPPINGS[node_alias] = display_name
                # 成功时不打印，最后统一汇总
            else:
                available_nodes = list(module.NODE_CLASS_MAPPINGS.keys())
                print(f"[JosiaNodes] ⚠️ {display_name} 未找到别名 {node_alias}，可用：{available_nodes}")
        else:
            print(f"[JosiaNodes] ⚠️ {display_name} 无 NODE_CLASS_MAPPINGS")
    except FileNotFoundError:
        print(f"[JosiaNodes] ❌ {display_name} 未找到文件 {module_file}")
    except Exception as e:
        print(f"[JosiaNodes] ❌ {display_name} 加载异常：{str(e)}")

# ==================== 批量注册所有节点 ====================
# 统一分类 ⚡️JosiaNodes（由 node_properties.NODE_CATEGORY 与各节点 CATEGORY 共同保证）
register_node("encoder", "JosiaEncoder", "Josia文本编码")
register_node("image_encode", "JosiaImageEncode", "Josia图像编码")
register_node("flow_valve", "JosiaFlowValve", "Josia流量阀门")
register_node("cache_cleanup", "JosiaCacheCleanup", "Josia缓存清理")
register_node("seed", "JosiaSeed", "Josia随机种子")
register_node("image_comparer", "JosiaImageComparer", "Josia图像对比")
register_node("image_scaling", "JosiaImageScaling", "Josia图像缩放")
register_node("group_controller", "JosiaGroupControllerM", "Josia多组控制")
register_node("group_controller", "JosiaGroupControllerS", "Josia单组控制")
register_node("group_controller", "JosiaGroupControllerG", "Josia分组控制")
register_node("lora_stack", "JosiaLoraStack", "JosiaLoRA堆叠")
register_node("checkpoint_plus", "JosiaCheckpointPlus", "Josia模型加载")
register_node("multi_image_loader", "JosiaMultiImageLoader", "Josia多图加载")
register_node("text_list", "JosiaTextList", "Josia文本列表")
register_node("text_save", "JosiaTextSave", "Josia文本保存")
register_node("style_select", "JosiaStyleSelect", "Josia风格选择")
register_node("media_save", "JosiaMediaSave", "Josia媒体保存")
register_node("load_latent", "JosiaLoadLatent", "Josia加载Latent")
register_node("idea_note", "JosiaIdeaNote", "Josia灵感便签")

# ==================== 兼容旧版导入 ====================
__all__ = [
    "NODE_CLASS_MAPPINGS",
    "NODE_DISPLAY_NAME_MAPPINGS",
    "WEB_DIRECTORY",
    "NODE_PACKAGE_DIR"
]

# ==================== 依赖安装器只读检测路由（方案 A+，不自动装包，规避注册表风险） ====================
try:
    import dep_check  # 注册 GET /josia_dep/check（探测可选格式依赖是否已装）
except Exception as _e:
    print(f"[JosiaNodes] ⚠️ 依赖检测路由注册失败：{_e}")

# ==================== LoRA 堆叠 · 触发词配置路由（user_config/lora_trigger 读写） ====================
try:
    import lora_trigger  # 注册 /josia_lora_trigger/* 并确保用户配置目录存在
except Exception as _e:
    print(f"[JosiaNodes] ⚠️ 触发词配置路由注册失败：{_e}")

# ==================== 最终验证输出 ====================
if NODE_CLASS_MAPPINGS:
    print(f"[JosiaNodes] ✅ JosiaNodes 加载成功，注册节点数：{len(NODE_CLASS_MAPPINGS)}"
          f"（分类 ⚡️JosiaNodes）")
else:
    print("[JosiaNodes] ⚠️ 无任何节点成功注册")

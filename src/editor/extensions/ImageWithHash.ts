import Image from "@tiptap/extension-image";
import { ReactNodeViewRenderer } from "@tiptap/react";
import { convertFileSrc } from "@tauri-apps/api/core";
import ImageView from "./ImageView";

let imageBasePath: string | null = null;
let currentExternalMdPath: string | null = null;
const imageBasePathListeners = new Set<() => void>();

/** 设置附件根目录(通常是 data_dir),供 renderHTML 拼接绝对路径后转 asset URL */
export function setImageBasePath(path: string) {
  imageBasePath = path;
  // 通知所有 ImageView 重新解析图片：首次渲染时 basePath 可能尚未初始化，
  // 待 get_data_dir 异步返回后需要让已渲染的图片重新解析一次
  imageBasePathListeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // 单个订阅者异常不影响其余订阅者
    }
  });
}

/** 获取附件根目录（供剪贴板等模块使用） */
export function getImageBasePath(): string | null {
  return imageBasePath;
}

/** 订阅 imageBasePath 变化，返回取消订阅函数 */
export function subscribeImageBasePath(fn: () => void): () => void {
  imageBasePathListeners.add(fn);
  return () => {
    imageBasePathListeners.delete(fn);
  };
}

/** 设置当前外部 MD 文件路径，供 renderHTML 解析相对路径图片 */
export function setCurrentExternalMdPath(path: string | null) {
  currentExternalMdPath = path;
}

/** 根据 hash + filename 构建附件绝对路径（与后端 attachment 存储结构一致） */
export function buildAttachmentPath(hash: string, filename: string): string | null {
  if (!imageBasePath || !hash || !filename) return null;
  const base = imageBasePath.replace(/\\/g, "/");
  return `${base}/attachments/${hash.slice(0, 2)}/${hash}/${filename}`;
}

/**
 * 将外部 MD 文件中的图片 src 解析为本地绝对路径。
 * 返回 null 表示：
 *  - 远程 URL（http/https/data）→ 应由浏览器直接加载
 *  - 无法解析（src 为空、externalMdPath 为空）
 */
export function resolveExternalImagePath(
  src: string | undefined,
  externalMdPath: string | null,
): string | null {
  if (!src || !externalMdPath) return null;

  // 远程 URL → 不本地处理
  if (src.startsWith("http://") || src.startsWith("https://") || src.startsWith("data:")) {
    return null;
  }

  const mdDir = externalMdPath.replace(/[/\\][^/\\]*$/, "");

  let absPath: string;
  if (/^[a-zA-Z]:[/\\]/.test(src) || src.startsWith("\\\\")) {
    absPath = src;
  } else if (src.startsWith("/")) {
    absPath = src;
  } else {
    absPath = mdDir + "/" + src;
  }

  // 标准化路径
  const normalized = absPath.replace(/\\/g, "/").replace(/\/+/g, "/");
  const parts = normalized.split("/");
  const resolved: string[] = [];
  for (const part of parts) {
    if (part === "." || part === "") continue;
    if (part === "..") {
      resolved.pop();
    } else {
      resolved.push(part);
    }
  }
  let finalPath = resolved.join("/");
  if (!/^[a-zA-Z]:/.test(finalPath) && !finalPath.startsWith("/")) {
    finalPath = "/" + finalPath;
  }

  return finalPath;
}

/**
 * 解析图片 src，处理 attachments/ jiandu://attachment/ 等协议路径，
 * 转为 WebView 可加载的 asset URL。若 src 为空或 hash+filename 可用，
 * 则优先从 hash+filename 重建（避免跨会话 asset URL 失效）。
 *
 * @param externalMdPath 外部 MD 文件的绝对路径，用于解析相对路径图片（非外部文件传 null）
 */
export function resolveImageSrc(
  src: string | undefined,
  hash?: string | null,
  filename?: string | null,
  externalMdPath?: string | null,
): string {
  // 1. attachments/ 相对路径 → 绝对路径 → asset URL
  if (src && src.startsWith("attachments/") && imageBasePath) {
    const abs = imageBasePath.replace(/\\/g, "/") + "/" + src;
    try {
      return convertFileSrc(abs);
    } catch {
      // 转换失败，保留原路径
    }
  }

  // 2. jiandu://attachment/{hash}/{filename} → 绝对路径 → asset URL
  if (src && src.startsWith("jiandu://attachment/") && imageBasePath) {
    const rest = src.slice("jiandu://attachment/".length);
    const slashIdx = rest.indexOf("/");
    if (slashIdx > 0) {
      const h = rest.slice(0, slashIdx);
      const f = rest.slice(slashIdx + 1);
      const abs =
        imageBasePath.replace(/\\/g, "/") +
        "/attachments/" +
        h.slice(0, 2) +
        "/" +
        h +
        "/" +
        f;
      try {
        return convertFileSrc(abs);
      } catch {
        // 保留原路径
      }
    }
  }

  // 3. 有 hash + filename 时，从附件路径重建（最可靠，避免了跨会话 asset URL 失效）
  if (hash && filename) {
    const abs = buildAttachmentPath(hash, filename);
    if (abs) {
      try {
        return convertFileSrc(abs);
      } catch {
        // 转换失败，继续往下
      }
    }
  }

  // 4. 外部 MD 文件的远程 URL → 原样返回，浏览器原生加载
  //    本地路径由 ImageView 组件异步加载（cmd_load_external_image），此处不处理
  if (src && externalMdPath) {
    if (src.startsWith("http://") || src.startsWith("https://") || src.startsWith("data:")) {
      return src;
    }
    // 本地路径：ImageView 会用 cmd_load_external_image 异步加载为 data URL
    // 这里返回空字符串作为占位，避免显示无效的绝对路径
    return "";
  }

  // 5. 兜底：返回原 src 或空字符串
  return src || "";
}

/** 将 attachments/ 相对路径、niaoque:// 协议或外部文件路径转为 file:// URL（供剪贴板使用） */
export function resolveFileUrl(
  src: string,
  hash?: string,
  filename?: string,
  externalMdPath?: string | null,
): string | null {
  let abs = "";

  // 外部 MD 文件的本地路径 → 解析绝对路径
  if (src && externalMdPath && !src.startsWith("http://") && !src.startsWith("https://") && !src.startsWith("data:")) {
    const mdDir = externalMdPath.replace(/[/\\][^/\\]*$/, "");
    if (/^[a-zA-Z]:[/\\]/.test(src) || src.startsWith("\\\\")) {
      abs = src;
    } else if (src.startsWith("/")) {
      abs = src;
    } else {
      abs = mdDir + "/" + src;
    }
    abs = abs.replace(/\\/g, "/");
    return "file:///" + abs;
  }

  if (!imageBasePath) return null;

  if (src.startsWith("attachments/")) {
    abs = imageBasePath.replace(/\\/g, "/") + "/" + src;
  } else if (src.startsWith("niaoque://attachment/")) {
    const rest = src.slice("niaoque://attachment/".length);
    const slashIdx = rest.indexOf("/");
    if (slashIdx > 0) {
      const h = rest.slice(0, slashIdx);
      const f = rest.slice(slashIdx + 1);
      abs = `${imageBasePath.replace(/\\/g, "/")}/attachments/${h.slice(0, 2)}/${h}/${f}`;
    }
  } else if (hash && filename) {
    const p = buildAttachmentPath(hash, filename);
    if (p) abs = p;
  }

  if (!abs) return null;
  return "file:///" + abs.replace(/\\/g, "/");
}

/**
 * 扩展 Tiptap Image 节点，附加 hash / filename / mime 属性，
 * 并在渲染时将 attachments/ 相对路径或 jiandu://attachment/ 协议路径
 * 转为 WebView 可加载的 convertFileSrc URL。
 *
 * 同时在渲染的 `<img>` 上添加 `data-file-url` 属性（file:// 格式），
 * 供剪贴板复制等场景使用，以解决外部应用无法访问 Tauri asset 协议的问题。
 */
const ImageWithHash = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      hash: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-hash"),
        renderHTML: (attributes) => {
          if (!attributes.hash) return {};
          return { "data-hash": attributes.hash };
        },
      },
      filename: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-filename"),
        renderHTML: (attributes) => {
          if (!attributes.filename) return {};
          return { "data-filename": attributes.filename };
        },
      },
      mime: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-mime"),
        renderHTML: (attributes) => {
          if (!attributes.mime) return {};
          return { "data-mime": attributes.mime };
        },
      },
    };
  },

  addNodeView() {
    return ReactNodeViewRenderer(ImageView);
  },

  renderHTML({ HTMLAttributes }) {
    let fileUrl = "";

    const rawSrc = HTMLAttributes.src;

    // 外部文件本地图片：HTML 输出保留原始相对路径，保证 Ctrl+C/V 可用
    // 内部文档/远程 URL：走 resolveImageSrc 正常解析
    const isExternalLocal = !!(rawSrc && currentExternalMdPath
      && !rawSrc.startsWith("http://") && !rawSrc.startsWith("https://") && !rawSrc.startsWith("data:")
      && !rawSrc.startsWith("attachments/") && !rawSrc.startsWith("jiandu://"));

    const src = isExternalLocal
      ? rawSrc
      : resolveImageSrc(rawSrc, undefined, undefined, currentExternalMdPath);
    if (rawSrc && rawSrc.startsWith("attachments/") && imageBasePath) {
      const abs = imageBasePath.replace(/\\/g, "/") + "/" + rawSrc;
      fileUrl = "file:///" + abs.replace(/\\/g, "/");
    }
    if (rawSrc && rawSrc.startsWith("jiandu://attachment/") && imageBasePath) {
      const rest = rawSrc.slice("jiandu://attachment/".length);
      const slashIdx = rest.indexOf("/");
      if (slashIdx > 0) {
        const hash = rest.slice(0, slashIdx);
        const filename = rest.slice(slashIdx + 1);
        const abs =
          imageBasePath.replace(/\\/g, "/") +
          "/attachments/" +
          hash.slice(0, 2) +
          "/" +
          hash +
          "/" +
          filename;
        fileUrl = "file:///" + abs.replace(/\\/g, "/");
      }
    }
    if (!fileUrl && HTMLAttributes.hash && HTMLAttributes.filename) {
      const fUrl = buildAttachmentPath(HTMLAttributes.hash, HTMLAttributes.filename);
      if (fUrl) {
        fileUrl = "file:///" + fUrl.replace(/\\/g, "/");
      }
    }
    // 外部 MD 文件的 file:// URL
    if (!fileUrl && rawSrc && currentExternalMdPath) {
      const fUrl = resolveFileUrl(rawSrc, HTMLAttributes.hash, HTMLAttributes.filename, currentExternalMdPath);
      if (fUrl) {
        fileUrl = fUrl;
      }
    }

    const result: Record<string, any> = {
      ...HTMLAttributes,
      src,
    };

    if (fileUrl) {
      result["data-file-url"] = fileUrl;
    }

    return ["img", result];
  },
});

export default ImageWithHash;

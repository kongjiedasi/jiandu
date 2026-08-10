import Image from "@tiptap/extension-image";
import { convertFileSrc } from "@tauri-apps/api/core";

let imageBasePath: string | null = null;

/** 设置附件根目录(通常是 data_dir),供 renderHTML 拼接绝对路径后转 asset URL */
export function setImageBasePath(path: string) {
  imageBasePath = path;
}

/** 获取附件根目录（供剪贴板等模块使用） */
export function getImageBasePath(): string | null {
  return imageBasePath;
}

/** 根据 hash + filename 构建附件绝对路径（与后端 attachment 存储结构一致） */
export function buildAttachmentPath(hash: string, filename: string): string | null {
  if (!imageBasePath || !hash || !filename) return null;
  const base = imageBasePath.replace(/\\/g, "/");
  return `${base}/attachments/${hash.slice(0, 2)}/${hash}/${filename}`;
}

/** 将 attachments/ 相对路径或 niaoque:// 协议转为 file:// URL（供剪贴板使用） */
export function resolveFileUrl(src: string, hash?: string, filename?: string): string | null {
  if (!imageBasePath) return null;

  let abs = "";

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
 * 并在渲染时将 attachments/ 相对路径或 niaoque://attachment/ 协议路径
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

  renderHTML({ HTMLAttributes }) {
    let src: string = HTMLAttributes.src;
    let fileUrl = "";

    // 1. attachments/ 相对路径 → 绝对路径 → asset URL
    if (src && src.startsWith("attachments/")) {
      if (imageBasePath) {
        const abs = imageBasePath.replace(/\\/g, "/") + "/" + src;
        fileUrl = "file:///" + abs.replace(/\\/g, "/");
        try {
          src = convertFileSrc(abs);
        } catch {
          // 转换失败时保留原路径,让浏览器自然报错
        }
      }
    }

    // 2. niaoque://attachment/{hash}/{filename} → 绝对路径 → asset URL
    if (src && src.startsWith("niaoque://attachment/")) {
      if (imageBasePath) {
        const rest = src.slice("niaoque://attachment/".length);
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
          try {
            src = convertFileSrc(abs);
          } catch {
            // 保留原路径
          }
        }
      }
    }

    // 3. 已经是 convertFileSrc 生成的 asset URL（粘贴/拖拽插入的图片）
    //    通过 data-hash + data-filename 重建 fileUrl
    if (!fileUrl && HTMLAttributes.hash && HTMLAttributes.filename) {
      const fUrl = buildAttachmentPath(HTMLAttributes.hash, HTMLAttributes.filename);
      if (fUrl) {
        fileUrl = "file:///" + fUrl.replace(/\\/g, "/");
      }
    }

    const result: Record<string, any> = {
      ...HTMLAttributes,
      src,
    };

    // 仅在渲染时附加 data-file-url（不存入 node attrs）
    if (fileUrl) {
      result["data-file-url"] = fileUrl;
    }

    return ["img", result];
  },
});

export default ImageWithHash;

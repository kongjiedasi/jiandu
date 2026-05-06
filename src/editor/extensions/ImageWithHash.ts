import Image from "@tiptap/extension-image";
import { convertFileSrc } from "@tauri-apps/api/core";

let imageBasePath: string | null = null;

/** 设置附件根目录(通常是 data_dir),供 renderHTML 拼接绝对路径后转 asset URL */
export function setImageBasePath(path: string) {
  imageBasePath = path;
}

/**
 * 扩展 Tiptap Image 节点，附加 hash / filename / mime 属性，
 * 并在渲染时将 attachments/ 相对路径或 niaoque://attachment/ 协议路径
 * 转为 WebView 可加载的 convertFileSrc URL。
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

    // 1. attachments/ 相对路径 → 绝对路径 → asset URL
    if (src && src.startsWith("attachments/")) {
      if (imageBasePath) {
        const abs = imageBasePath.replace(/\\/g, "/") + "/" + src;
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
          try {
            src = convertFileSrc(abs);
          } catch {
            // 保留原路径
          }
        }
      }
    }

    return [
      "img",
      {
        ...HTMLAttributes,
        src,
      },
    ];
  },
});

export default ImageWithHash;

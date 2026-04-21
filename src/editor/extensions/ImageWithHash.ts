import Image from "@tiptap/extension-image";

/**
 * 扩展 Tiptap Image 节点，附加 hash / filename / mime 属性，
 * 供图片拖拽到外部时识别附件并构造 file:/// URL。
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
});

export default ImageWithHash;

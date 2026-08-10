import { Extension } from '@tiptap/core'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    historyReset: {
      /**
       * 清空撤销/重做历史。在切换文档/外部文件后调用，
       * 确保撤销不会跨越不同文件的数据边界。
       */
      resetHistory: () => ReturnType
    }
  }
}

/**
 * 查找 prosemirror-history 插件的 PluginKey 实例。
 * 新版 ProseMirror 中 plugin.key 直接是字符串 "history$"，不是 PluginKey 对象。
 */
function findHistoryPlugin(state: any) {
  for (const plugin of state.plugins || []) {
    const key = typeof plugin.key === 'string' ? plugin.key : plugin.key?.key
    if (key === 'history$' && plugin.spec.state?.init) {
      return plugin
    }
  }
  return null
}

/**
 * 为传入的 transaction 设置历史重置 meta。
 * 可直接在外部加载流程中调用，无需经过 TipTap 命令链。
 */
export function applyHistoryReset(state: any, tr: any): void {
  const historyPlugin = findHistoryPlugin(state)
  if (historyPlugin) {
    const freshState = historyPlugin.spec.state.init(state.config, state)
    tr.setMeta(historyPlugin.key, {
      redo: false,
      historyState: freshState,
    })
  }
}

/**
 * 获取当前编辑器的 history 插件状态（含 done/undone 栈）。
 * 用于在切换外部文件前保存撤销历史，切回时恢复。
 */
export function getHistoryState(state: any): any | null {
  const hp = findHistoryPlugin(state)
  if (!hp) return null
  // 直接从 state 对象上读取插件状态，用实际的 plugin.key（字符串）
  const histState = state[hp.key]
  return histState ?? null
}

/**
 * 将之前保存的 history 插件状态恢复到 transaction 上。
 * dispatch 该 transaction 后编辑器的撤销/重做栈即恢复为保存时的状态。
 */
export function restoreHistoryState(state: any, tr: any, savedHistState: any): void {
  const historyPlugin = findHistoryPlugin(state)
  if (historyPlugin && savedHistState) {
    tr.setMeta(historyPlugin.key, {
      redo: false,
      historyState: savedHistState,
    })
  }
}

/**
 * 提供 resetHistory 命令的扩展。
 * 通过重建 prosemirror-history 插件状态来清空撤销/重做栈。
 */
export const HistoryReset = Extension.create({
  name: 'historyReset',

  addCommands() {
    return {
      resetHistory:
        () =>
        ({ state, tr, dispatch }: { state: any; tr: any; dispatch: any }) => {
          // can() 检查时不执行实际操作
          if (!dispatch) return true

          const historyPlugin = findHistoryPlugin(state)
          if (!historyPlugin) return false

          const freshState = historyPlugin.spec.state.init(state.config, state)
          // 直接修改 TipTap 传入的 tr，TipTap 会在命令返回后 dispatch 它
          tr.setMeta(historyPlugin.key, {
            redo: false,
            historyState: freshState,
          })
          return true
        },
    }
  },
})

export default HistoryReset

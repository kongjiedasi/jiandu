import { useCallback } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { useExternalFileStore } from '../stores/externalFileStore';
import { pushToast } from '../stores/toastStore';

interface OpenMarkdownResult {
  tiptap_json: string;
  title: string;
}

export function useExternalFile() {
  const {
    currentExternalPath,
    isDirty,
    openExternalFile,
    closeExternalFile,
    setDirty,
    removeRecentFile,
  } = useExternalFileStore();

  /** 打开一个 .md 文件，返回解析后的 Tiptap JSON（优先使用缓存） */
  const openFile = useCallback(
    async (filePath: string): Promise<OpenMarkdownResult | null> => {
      try {
        const store = useExternalFileStore.getState();
        const cached = store.dirtyFiles[filePath];

        let result: OpenMarkdownResult;
        if (cached) {
          // 有未保存缓存，直接用缓存内容
          const filename = filePath.split(/[/\\]/).pop() ?? '';
          result = { tiptap_json: cached, title: filename.replace(/\.md$/, '') };
        } else {
          result = await invoke<OpenMarkdownResult>('cmd_open_markdown_file', { path: filePath });
          // 从磁盘全新读取，确保该路径的脏记录和基线都被清掉，
          // 以磁盘内容为唯一基准，openExternalFile 会据此设置 isDirty: false
          useExternalFileStore.getState().clearDirtyFile(filePath);
        }

        openExternalFile(filePath, result.title);
        return result;
      } catch (err) {
        const msg = String(err);
        if (msg.includes('文件不存在')) {
          removeRecentFile(filePath);
          pushToast({ type: 'error', title: '文件不存在', message: '文件已移动或删除' });
        } else {
          pushToast({ type: 'error', title: '打开失败', message: msg });
        }
        return null;
      }
    },
    [openExternalFile, removeRecentFile]
  );

  /** 保存当前外部文件 */
  const saveFile = useCallback(
    async (tiptapJson: string): Promise<boolean> => {
      if (!currentExternalPath) return false;
      try {
        await invoke('cmd_save_markdown_file', {
          path: currentExternalPath,
          tiptapJson,
        });
        const store = useExternalFileStore.getState();
        store.setOriginalContent(currentExternalPath, tiptapJson);
        store.clearDirtyFile(currentExternalPath);
        pushToast({ type: 'success', title: '已保存', message: currentExternalPath });
        return true;
      } catch (err) {
        pushToast({ type: 'error', title: '保存失败', message: String(err) });
        return false;
      }
    },
    [currentExternalPath]
  );

  /** 关闭当前外部文件 */
  const closeFile = useCallback(() => {
    closeExternalFile();
  }, [closeExternalFile]);

  return {
    currentExternalPath,
    isDirty,
    openFile,
    saveFile,
    closeFile,
    setDirty,
  };
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { useDocumentStore } from '../stores';
import { pushToast } from '../stores/toastStore';
import type { useEditor } from '@tiptap/react';

interface UseSaveDocumentOptions {
  editor: ReturnType<typeof useEditor> | null;
  /** 外部文件保存回调，返回 true 表示已处理（拦截保存） */
  onSaveExternal?: () => Promise<boolean>;
  /** 当前是否有外部文件打开 */
  hasExternalFile?: boolean;
}

export interface SaveState {
  status: 'idle' | 'saving' | 'saved' | 'error';
  savedAt: Date | null;
  errorMessage: string | null;
}

export function useSaveDocument({ editor, onSaveExternal, hasExternalFile }: UseSaveDocumentOptions) {
  const [saveState, setSaveState] = useState<SaveState>({
    status: 'idle',
    savedAt: null,
    errorMessage: null,
  });

  const { activeDocument, isDirty, saveDocument, setDirty } = useDocumentStore();

  // 用 ref 持有最新值，让 executeSave 不依赖这些值做 dep，避免 debounce 被意外重置
  const editorRef = useRef(editor);
  editorRef.current = editor;
  const activeDocumentRef = useRef(activeDocument);
  activeDocumentRef.current = activeDocument;
  const saveDocumentRef = useRef(saveDocument);
  saveDocumentRef.current = saveDocument;
  // 用 ref 持有最新的外部文件保存回调与状态，供 Ctrl+S 监听器读取，
  // 避免 effect 因依赖稳定只注册一次导致读到过期的闭包值
  const onSaveExternalRef = useRef(onSaveExternal);
  onSaveExternalRef.current = onSaveExternal;
  const hasExternalFileRef = useRef(hasExternalFile);
  hasExternalFileRef.current = hasExternalFile;

  // 并发互斥标志：防止自动保存与手动保存同时执行导致内容静默覆盖
  const isSavingRef = useRef(false);

  // debounce timer 和 idle timer
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearDebounce = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  }, []);

  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current !== null) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  }, []);

  // 核心保存逻辑：通过 ref 读取最新值，stable 引用不随 dep 变化
  const executeSave = useCallback(async () => {
    // 互斥检查：若当前已有保存在执行，直接跳过，防止并发竞态
    if (isSavingRef.current) return;

    const currentEditor = editorRef.current;
    const currentDoc = activeDocumentRef.current;
    const currentSave = saveDocumentRef.current;

    if (!currentEditor || !currentDoc) return;

    isSavingRef.current = true;
    clearDebounce();
    clearIdleTimer();

    setSaveState({ status: 'saving', savedAt: null, errorMessage: null });

    try {
      const contentJson = JSON.stringify(currentEditor.getJSON());
      await currentSave(currentDoc.id, currentDoc.title, contentJson);

      // service 调用成功后才重置 dirty，确保失败时 dirty 状态得以保留
      setDirty(false);

      const now = new Date();
      setSaveState({ status: 'saved', savedAt: now, errorMessage: null });

      // 2s 后自动回到 idle
      idleTimerRef.current = setTimeout(() => {
        setSaveState((prev) =>
          prev.status === 'saved'
            ? { status: 'idle', savedAt: prev.savedAt, errorMessage: null }
            : prev
        );
      }, 2000);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setSaveState({ status: 'error', savedAt: null, errorMessage: message });
      pushToast({ type: 'error', title: '保存失败', message, duration: 5000 });
    } finally {
      // 无论成功或失败，始终释放互斥锁
      isSavingRef.current = false;
    }
  }, [clearDebounce, clearIdleTimer, setDirty]); // stable：仅依赖同样 stable 的 clearXxx 与 setDirty

  // 手动保存触发器（供外部直接调用）
  const triggerSave = useCallback(() => {
    void executeSave();
  }, [executeSave]);

  // 监听 isDirty：dirty 变为 true 时启动 2s debounce
  useEffect(() => {
    if (!isDirty) {
      clearDebounce();
      return;
    }

    clearDebounce();
    debounceTimerRef.current = setTimeout(() => {
      void executeSave();
    }, 2000);

    return () => {
      clearDebounce();
    };
  }, [isDirty, executeSave, clearDebounce]);

  // Ctrl+S 快捷键监听
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key === 's') {
        event.preventDefault();
        // 外部文件优先
        if (hasExternalFileRef.current && onSaveExternalRef.current) {
          void onSaveExternalRef.current();
          return;
        }
        if (activeDocumentRef.current) {
          clearDebounce();
          void executeSave();
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [executeSave, clearDebounce]); // onSaveExternal/hasExternalFile 走 ref，不做 dep

  // 卸载时清理所有 timer
  useEffect(() => {
    return () => {
      clearDebounce();
      clearIdleTimer();
    };
  }, [clearDebounce, clearIdleTimer]);

  return { saveState, triggerSave };
}

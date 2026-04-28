interface ShortcutItem {
  keys: string;
  desc: string;
}

interface ShortcutGroup {
  title: string;
  items: ShortcutItem[];
}

const GROUPS: ShortcutGroup[] = [
  {
    title: "文档",
    items: [
      { keys: "Ctrl + S", desc: "保存当前文档" },
      { keys: "Ctrl + N", desc: "新建文档" },
      { keys: "Delete", desc: "软删除选中文档（移入回收站）" },
    ],
  },
  {
    title: "搜索与导航",
    items: [
      { keys: "Ctrl + K", desc: "打开全局搜索" },
      { keys: "Esc", desc: "关闭当前面板 / 弹窗" },
      { keys: "Enter", desc: "确认重命名 / 提交搜索" },
    ],
  },
  {
    title: "编辑器",
    items: [
      { keys: "/", desc: "唤起斜杠命令菜单" },
      { keys: "↑ / ↓", desc: "斜杠菜单中移动选择" },
      { keys: "Enter", desc: "斜杠菜单中确认插入" },
    ],
  },
  {
    title: "系统",
    items: [
      { keys: "F12 / Ctrl + Shift + I", desc: "已禁用（开发者工具）" },
      { keys: "F5 / Ctrl + R", desc: "已禁用（页面刷新）" },
      { keys: "Ctrl + P", desc: "已禁用（打印）" },
    ],
  },
];

export default function ShortcutSection() {
  return (
    <section className="space-y-3">
      <header>
        <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
          快捷键
        </h3>
        <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
          Phase 5 将开放自定义快捷键。
        </p>
      </header>

      <div className="space-y-4">
        {GROUPS.map((group) => (
          <div key={group.title}>
            <h4 className="text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
              {group.title}
            </h4>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
              {group.items.map((item) => (
                <div key={item.keys} className="contents">
                  <dt>
                    <kbd className="inline-block px-1.5 py-0.5 text-xs font-mono rounded border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200">
                      {item.keys}
                    </kbd>
                  </dt>
                  <dd className="text-neutral-700 dark:text-neutral-300 self-center">
                    {item.desc}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
    </section>
  );
}

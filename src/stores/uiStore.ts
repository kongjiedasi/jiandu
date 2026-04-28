import { createContext, useContext, useReducer, type ReactNode, createElement } from "react";

// 视图状态类型
export type ViewState = "empty" | "editor";

// Store 状态
interface UIState {
  view: ViewState;
}

// Action 类型
type UIAction = { type: "SET_VIEW"; payload: ViewState };

// 初始状态
const initialState: UIState = {
  view: "empty",
};

// Reducer
function uiReducer(state: UIState, action: UIAction): UIState {
  switch (action.type) {
    case "SET_VIEW":
      return { ...state, view: action.payload };
    default:
      return state;
  }
}

// Context 类型
interface UIContextValue {
  state: UIState;
  dispatch: React.Dispatch<UIAction>;
}

// Context
const UIContext = createContext<UIContextValue | null>(null);

// Provider Props
interface UIProviderProps {
  children: ReactNode;
}

// Provider 组件
export function UIProvider({ children }: UIProviderProps) {
  const [state, dispatch] = useReducer(uiReducer, initialState);
  return createElement(UIContext.Provider, { value: { state, dispatch } }, children);
}

// Hook
export function useUIStore(): UIContextValue {
  const ctx = useContext(UIContext);
  if (!ctx) {
    throw new Error("useUIStore 必须在 UIProvider 内部使用");
  }
  return ctx;
}

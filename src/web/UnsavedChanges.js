import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useBlocker } from "react-router-dom";
const Guard = createContext(null);
export function useLeave() {
  return useContext(Guard).leave;
}
export function useDirty(dirty) {
  const { sources } = useContext(Guard),
    id = useRef(Symbol());
  useLayoutEffect(() => {
    const key = id.current,
      active = sources.current;
    if (dirty) active.add(key);
    return () => {
      active.delete(key);
    };
  }, [dirty, sources]);
}
export function UnsavedChanges({ children }) {
  const sources = useRef(new Set()),
    dialog = useRef(null),
    [action, setAction] = useState(null);
  const blocked = useBlocker(useCallback(() => sources.current.size > 0, []));
  const leave = useCallback((fn) => {
    if (sources.current.size) setAction(() => fn);
    else fn();
  }, []);
  const open = !!action || blocked.state === "blocked";
  function stay() {
    setAction(null);
    if (blocked.state === "blocked") blocked.reset();
  }
  function discard() {
    sources.current.clear();
    setAction(null);
    if (blocked.state === "blocked") blocked.proceed();
    else action?.();
  }
  useEffect(() => {
    if (open && !dialog.current.open) dialog.current.showModal();
    else if (!open && dialog.current.open) dialog.current.close();
  }, [open]);
  useEffect(() => {
    const unload = (e) => {
      if (sources.current.size) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", unload);
    return () => window.removeEventListener("beforeunload", unload);
  }, []);
  return (
    <Guard.Provider value={{ sources, leave }}>
      {children}
      <dialog
        ref={dialog}
        aria-labelledby="unsaved-title"
        onCancel={(e) => {
          e.preventDefault();
          stay();
        }}
      >
        <h2 id="unsaved-title">Discard unsaved changes?</h2>
        <p>Your edits will be lost if you leave now.</p>
        <button autoFocus onClick={stay}>
          Keep editing
        </button>{" "}
        <button onClick={discard}>Discard and leave</button>
      </dialog>
    </Guard.Provider>
  );
}

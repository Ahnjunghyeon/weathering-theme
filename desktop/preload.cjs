const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("sky", {
  copyWindhawk: (target) => ipcRenderer.invoke("sky:copy-windhawk", target),
  setFolderIcon: (style) => ipcRenderer.invoke("sky:folder-icon", style),
  state: () => ipcRenderer.invoke("sky:state"),
  command: (action, value) => ipcRenderer.invoke("sky:command", action, value),
  subscribe: (listener) => {
    const handler = (_event, state) => listener(state);
    ipcRenderer.on("sky:updated", handler);
    return () => ipcRenderer.removeListener("sky:updated", handler);
  },
});

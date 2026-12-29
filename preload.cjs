'use strict'
const { ipcRenderer, contextBridge } = require('electron')
contextBridge.exposeInMainWorld('orion', {
  invoke: async (op, args = {}) => {
    const reply = await ipcRenderer.invoke('orion:action', op, args)
    if (reply.error) throw Error(reply.error)
    return reply.value
  },
  onEvent: fn => {
    const listener = (_event, payload) => fn(payload)
    ipcRenderer.on('orion:event', listener)
    return () => ipcRenderer.removeListener('orion:event', listener)
  },
})

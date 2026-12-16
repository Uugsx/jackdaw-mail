import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
import {
  nativeMenuActionChannel,
  nativeMenuLabelsChannel,
  type NativeMenuLabels,
} from '../../../app/logic/util/nativeMenu'
import {
  nativeConfirmChannel,
  nativeDialogLabelsChannel,
  type NativeConfirmRequest,
  type NativeDialogLabels,
} from '../../../app/logic/util/nativeDialogs'
import {
  composeWindowCloseChannel,
  composeWindowClosedChannel,
  composeWindowCloseGuardChannel,
  composeWindowCloseRequestChannel,
  composeWindowDataChannel,
  composeWindowFocusChannel,
  composeWindowOpenChannel,
  composeWindowSendChannel,
  composeWindowSendRequestChannel,
  composeWindowSendResponseChannel,
  composeWindowSearchContactsChannel,
  composeWindowSearchContactsRequestChannel,
  composeWindowSearchContactsResponseChannel,
  isComposeWindowPayload,
  isComposeWindowSendResult,
  isComposeWindowPersonArray,
  type ComposeWindowMail,
  type ComposeWindowPerson,
  type ComposeWindowSendResult,
} from '../../../app/logic/Mail/Composer/ComposeWindowProtocol'
import {
  messageWindowCloseChannel,
  messageWindowClosedChannel,
  messageWindowDataChannel,
  messageWindowFocusChannel,
  messageWindowOpenChannel,
  messageWindowReplyChannel,
  messageWindowReplyRequestChannel,
  isMessageWindowReplyMode,
  isMessageWindowPayload,
  type MessageWindowReplyMode,
  type MessageWindowPayload,
} from '../../../app/logic/Mail/MessageWindowProtocol'

// Custom APIs for renderer
const api = {
  onNativeMenuAction: (callback: (action: string) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, action: unknown): void => {
      if (typeof action === 'string') {
        callback(action)
      }
    }
    ipcRenderer.on(nativeMenuActionChannel, listener)
    return () => ipcRenderer.removeListener(nativeMenuActionChannel, listener)
  },
  setNativeMenuLabels: (labels: NativeMenuLabels): void => {
    ipcRenderer.send(nativeMenuLabelsChannel, labels)
  },
  setNativeDialogLabels: (labels: NativeDialogLabels): void => {
    ipcRenderer.send(nativeDialogLabelsChannel, labels)
  },
  /** Синхронно, как `window.confirm()`: вызывающий код ждёт ответа */
  showNativeConfirm: (request: NativeConfirmRequest): boolean => {
    return ipcRenderer.sendSync(nativeConfirmChannel, request) === true
  },
  openComposeWindow: (windowID: string, payload: ComposeWindowMail): void => {
    ipcRenderer.send(composeWindowOpenChannel, windowID, payload)
  },
  focusComposeWindow: (windowID: string): void => {
    ipcRenderer.send(composeWindowFocusChannel, windowID)
  },
  closeComposeWindow: (windowID: string): void => {
    ipcRenderer.send(composeWindowCloseChannel, windowID)
  },
  /** Пока подписка жива, окно не закрывается само, а просит об этом renderer */
  onComposeWindowCloseRequest: (callback: () => void): (() => void) => {
    const listener = (): void => callback()
    ipcRenderer.on(composeWindowCloseRequestChannel, listener)
    ipcRenderer.send(composeWindowCloseGuardChannel, true)
    return () => {
      ipcRenderer.removeListener(composeWindowCloseRequestChannel, listener)
      ipcRenderer.send(composeWindowCloseGuardChannel, false)
    }
  },
  getComposeWindowData: (windowID: string): Promise<ComposeWindowMail | null> => {
    return ipcRenderer.invoke(composeWindowDataChannel, windowID)
  },
  sendComposeWindowMail: async (windowID: string, payload: ComposeWindowMail): Promise<ComposeWindowSendResult> => {
    let result: unknown = await ipcRenderer.invoke(composeWindowSendChannel, windowID, payload)
    return isComposeWindowSendResult(result)
      ? result
      : { ok: false, errorMessage: 'Compose window send failed' }
  },
  searchComposeWindowContacts: async (windowID: string, searchText: string): Promise<ComposeWindowPerson[]> => {
    let result: unknown = await ipcRenderer.invoke(composeWindowSearchContactsChannel, windowID, searchText)
    return isComposeWindowPersonArray(result) ? result : []
  },
  onComposeWindowSendRequest: (callback: (requestID: string, windowID: string, payload: ComposeWindowMail) => void): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      requestID: unknown,
      windowID: unknown,
      payload: unknown,
    ): void => {
      if (typeof requestID === 'string' && typeof windowID === 'string' && isComposeWindowPayload(payload)) {
        callback(requestID, windowID, payload)
      }
    }
    ipcRenderer.on(composeWindowSendRequestChannel, listener)
    return () => ipcRenderer.removeListener(composeWindowSendRequestChannel, listener)
  },
  respondToComposeWindowSend: (requestID: string, result: ComposeWindowSendResult): void => {
    ipcRenderer.send(composeWindowSendResponseChannel, requestID, result)
  },
  onComposeWindowSearchContactsRequest: (callback: (requestID: string, windowID: string, searchText: string) => void): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      requestID: unknown,
      windowID: unknown,
      searchText: unknown,
    ): void => {
      if (typeof requestID === 'string' && typeof windowID === 'string' &&
          typeof searchText === 'string') {
        callback(requestID, windowID, searchText)
      }
    }
    ipcRenderer.on(composeWindowSearchContactsRequestChannel, listener)
    return () => ipcRenderer.removeListener(composeWindowSearchContactsRequestChannel, listener)
  },
  respondToComposeWindowSearchContacts: (requestID: string, result: ComposeWindowPerson[]): void => {
    ipcRenderer.send(composeWindowSearchContactsResponseChannel, requestID, result)
  },
  onComposeWindowClosed: (callback: (windowID: string) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, windowID: unknown): void => {
      if (typeof windowID === 'string') {
        callback(windowID)
      }
    }
    ipcRenderer.on(composeWindowClosedChannel, listener)
    return () => ipcRenderer.removeListener(composeWindowClosedChannel, listener)
  },
  openMessageWindow: (windowID: string, payload: MessageWindowPayload): void => {
    ipcRenderer.send(messageWindowOpenChannel, windowID, payload)
  },
  focusMessageWindow: (windowID: string): void => {
    ipcRenderer.send(messageWindowFocusChannel, windowID)
  },
  closeMessageWindow: (windowID: string): void => {
    ipcRenderer.send(messageWindowCloseChannel, windowID)
  },
  getMessageWindowData: (windowID: string): Promise<MessageWindowPayload | null> => {
    return ipcRenderer.invoke(messageWindowDataChannel, windowID)
  },
  requestMessageWindowReply: (windowID: string, replyAll = false): void => {
    ipcRenderer.send(messageWindowReplyChannel, windowID, replyAll ? 'replyAll' : 'reply')
  },
  onMessageWindowReplyRequest: (
    callback: (
      windowID: string,
      mode: MessageWindowReplyMode,
      payload: MessageWindowPayload,
    ) => void,
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      windowID: unknown,
      mode: unknown,
      payload: unknown,
    ): void => {
      if (
        typeof windowID === 'string' &&
        isMessageWindowReplyMode(mode) &&
        isMessageWindowPayload(payload)
      ) {
        callback(windowID, mode, payload)
      }
    }
    ipcRenderer.on(messageWindowReplyRequestChannel, listener)
    return () => ipcRenderer.removeListener(messageWindowReplyRequestChannel, listener)
  },
  onMessageWindowClosed: (callback: (windowID: string) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, windowID: unknown): void => {
      if (typeof windowID === 'string') {
        callback(windowID)
      }
    }
    ipcRenderer.on(messageWindowClosedChannel, listener)
    return () => ipcRenderer.removeListener(messageWindowClosedChannel, listener)
  }
}

/** Окну нужны только каналы входа OAuth (`logic/Auth/UI/OAuth2Window.ts`).
 * Полный `ipcRenderer` и `process.env` при XSS отдали бы странице все каналы и переменные окружения. */
const kRendererIPCChannelPrefix = 'oauth2-'

function isRendererIPCChannel(channel: unknown): channel is string {
  return typeof channel === 'string' && channel.startsWith(kRendererIPCChannelPrefix)
}

const restrictedElectronAPI = {
  ipcRenderer: {
    send: (channel: string, ...args: unknown[]): void => {
      if (isRendererIPCChannel(channel)) {
        electronAPI.ipcRenderer.send(channel, ...args)
      }
    },
    on: (channel: string, listener: (...args: any[]) => void): (() => void) => {
      return isRendererIPCChannel(channel) ? electronAPI.ipcRenderer.on(channel, listener) : () => undefined
    },
    removeListener: (channel: string, listener: (...args: any[]) => void): void => {
      if (isRendererIPCChannel(channel)) {
        electronAPI.ipcRenderer.removeListener(channel, listener)
      }
    },
  },
}

// Use `contextBridge` APIs to expose Electron APIs to
// renderer only if context isolation is enabled, otherwise
// just add to the DOM global.
if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', restrictedElectronAPI)
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    console.error(error)
  }
} else {
  // @ts-ignore (define in dts)
  window.electron = restrictedElectronAPI
  // @ts-ignore (define in dts)
  window.api = api
}

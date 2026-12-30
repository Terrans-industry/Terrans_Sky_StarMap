// 星图与外部APP的双向通信桥接层
// 支持: BroadcastChannel(同源网页), WebView2(WPF), AndroidBridge(Android), WKWebView(iOS)
import { normalizeLanguage } from '@/language.js'

const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('stel-bridge') : null

// 向APP发送事件（星图→APP方向）
export function sendToApp (event, data) {
  const msg = { event, data, timestamp: Date.now() }

  if (channel) channel.postMessage(msg)

  // WPF WebView2
  if (window.chrome && window.chrome.webview) {
    window.chrome.webview.postMessage(JSON.stringify(msg))
  }
  // Android WebView
  if (window.AndroidBridge) {
    window.AndroidBridge.onMessage(JSON.stringify(msg))
  }
  // iOS WKWebView
  if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.bridge) {
    window.webkit.messageHandlers.bridge.postMessage(msg)
  }
}

// 接收APP发来的命令（APP→星图方向）
// 使用模块级变量保存当前回调，WebView2 监听器只注册一次，防止重复累积
let _currentCallback = null
let pendingLanguage = null

function dispatchAppCommand (message) {
  let msg = message
  if (typeof msg === 'string') {
    try {
      msg = JSON.parse(msg)
    } catch (e) {
      return
    }
  }
  if (!msg || msg.event !== 'appCommand' || !msg.data) return
  if (_currentCallback) {
    _currentCallback(msg)
  } else if (msg.data.command === 'setLanguage' && normalizeLanguage(msg.data.lang)) {
    pendingLanguage = msg
  }
}

window.dispatchAppCommand = dispatchAppCommand
if (window.chrome && window.chrome.webview) {
  window.chrome.webview.addEventListener('message', e => dispatchAppCommand(e.data))
}
if (channel) channel.onmessage = e => dispatchAppCommand(e.data)

export function onAppMessage (callback) {
  _currentCallback = callback
  if (pendingLanguage) {
    const message = pendingLanguage
    pendingLanguage = null
    callback(message)
  }
  return () => {
    if (_currentCallback === callback) _currentCallback = null
  }
}

/* This entry point also runs in Word webviews that cannot load JavaScript modules. */
(function () {
  var status = document.getElementById('status')
  var help = document.getElementById('startup-help')
  var office = document.createElement('script')
  var pane = document.createElement('script')

  function report(message) {
    status.textContent = message
    help.removeAttribute('hidden')
  }

  if (!('noModule' in pane) || !window.fetch || !window.AbortSignal || !window.AbortSignal.timeout) {
    report('This Word installation uses an older browser engine. Update Office and make sure Microsoft Edge WebView2 Runtime is installed, then reopen Word.')
    return
  }

  var waitingForOffice = false
  var timer = window.setTimeout(function () {
    report(waitingForOffice
      ? 'Word has not connected to Avid. Close and reopen the Avid pane. If this continues, restart Word.'
      : 'Microsoft Office.js could not be loaded. Check your internet connection and reopen the Avid pane.')
  }, 12000)

  document.addEventListener('avid:word-started', function () {
    window.clearTimeout(timer)
    help.setAttribute('hidden', '')
  })

  function failed(message) {
    window.clearTimeout(timer)
    report(message)
  }

  office.src = 'https://appsforoffice.microsoft.com/lib/1/hosted/office.js'
  office.onerror = function () { failed('Microsoft Office.js could not be loaded. Check your internet connection and reopen the Avid pane.') }
  office.onload = function () {
    if (!window.Office || typeof window.Office.onReady !== 'function') {
      office.onerror()
      return
    }
    waitingForOffice = true
    status.textContent = 'Connecting to Microsoft Word…'
    pane.type = 'module'
    pane.src = './task-pane.mjs'
    pane.onerror = function () { failed('Word could not load the Avid pane scripts. Update Office and reopen the pane.') }
    document.head.appendChild(pane)
  }
  document.head.appendChild(office)
}())

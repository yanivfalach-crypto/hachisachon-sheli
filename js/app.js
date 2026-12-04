SavingsApp.start();
if (window.SavingsSync) SavingsSync.start(SavingsApp);

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(function () {});
}

(function () {
  var system=window.matchMedia('(prefers-color-scheme: dark)');
  function apply(choice) {
    document.documentElement.dataset.appearance=choice;
    document.documentElement.dataset.theme=choice==='system'?(system.matches?'dark':'light'):choice;
  }
  var stored;try{stored=localStorage.getItem('anyryde.appearance');}catch(e){}
  apply(['light','dark'].includes(stored)?stored:'system');
  system.addEventListener('change',function(){apply(document.documentElement.dataset.appearance);});
  window.addEventListener('anyryde-appearance',function(event){apply(event.detail);});
})();

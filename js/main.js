// main.js — comportamiento común de las páginas públicas de CP BerryTech
(function () {
  'use strict';

  // Año dinámico en el footer
  const year = document.getElementById('year');
  if (year) year.textContent = new Date().getFullYear();

  // Menú hamburguesa
  const hamBtn  = document.getElementById('hamBtn');
  const mobMenu = document.getElementById('mobMenu');
  if (hamBtn && mobMenu) {
    hamBtn.addEventListener('click', () => mobMenu.classList.toggle('open'));
    mobMenu.querySelectorAll('a').forEach(a => a.addEventListener('click', () => mobMenu.classList.remove('open')));
  }

  // Animaciones fade-up al hacer scroll
  const io = new IntersectionObserver(entries => {
    entries.forEach(e => { if (e.isIntersecting) e.target.classList.add('v'); });
  }, { threshold: 0.10 });
  document.querySelectorAll('.fu').forEach(el => io.observe(el));
})();

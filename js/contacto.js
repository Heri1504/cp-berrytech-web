// contacto.js — formulario de contacto (abre el cliente de correo)
(function () {
  'use strict';

  const form = document.getElementById('contactForm');
  if (!form) return;

  const MAX = { name: 100, ranch: 120, location: 120, phone: 30, email: 254, msg: 2000 };
  const val = id => document.getElementById(id).value.trim().slice(0, MAX[id] || 200);

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const name     = val('name');
    const ranch    = val('ranch');
    const location = val('location');
    const phone    = val('phone');
    const email    = val('email');
    const interest = val('interest');
    const msg      = val('msg');

    if (!name || !email || !msg) { form.reportValidity(); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      document.getElementById('email').focus();
      return;
    }

    const subject = encodeURIComponent('Solicitud de información — CP BerryTech');
    const body = encodeURIComponent(
      `Nombre: ${name}\nRancho/Huerta: ${ranch}\nUbicación: ${location}\nTeléfono: ${phone}\nCorreo: ${email}\nInterés: ${interest}\n\nMensaje:\n${msg}`
    );
    window.location.href = `mailto:cpberrytech@gmail.com?subject=${subject}&body=${body}`;
  });
})();

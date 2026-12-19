// Alegra POS no muestra el id de la factura en la pantalla ni en la URL. Este script corre en
// el mundo de la página (manifest: "world": "MAIN") para poder leer los datos de React del
// detalle de la venta. Cuando tirilla-boton.js dispara «civa-tirilla-pedir-id» sobre el título
// de la factura, sube por los componentes hasta el que recibe la factura y deja su id en el
// atributo data-civa-id del título. Solo lee: no cambia nada de Alegra.

;(() => {
  "use strict"

  document.addEventListener("civa-tirilla-pedir-id", (e) => {
    const titulo = e.target
    if (!(titulo instanceof Element)) return
    const clave = Object.keys(titulo).find((k) => k.startsWith("__reactFiber"))
    let fibra = clave && titulo[clave]
    for (let i = 0; fibra && i < 80; i++, fibra = fibra.return) {
      const props = fibra.memoizedProps
      if (!props || typeof props !== "object") continue
      for (const v of Object.values(props)) {
        if (v && typeof v === "object" && v.id && v.numberTemplate) {
          titulo.setAttribute("data-civa-id", String(v.id))
          return
        }
      }
    }
  })
})()

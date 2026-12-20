// Alegra POS no muestra el id de la factura en la pantalla ni en la URL. Este script corre en
// el mundo de la página (manifest: "world": "MAIN") para poder leer los datos de React.
// Cuando tirilla-boton.js dispara «civa-tirilla-pedir-id» sobre un elemento (el título del
// detalle en el Historial de ventas o el botón «Imprimir» del modal de fin de venta), sube por
// los componentes hasta el primero que recibe una factura y deja su id en data-civa-id (y su
// número en data-civa-numero). Solo lee: no cambia nada de Alegra.

;(() => {
  "use strict"

  /** Una factura de Alegra: tiene id y numeración, o id, ítems y total. */
  const esFactura = (v) =>
    v && typeof v === "object" && !Array.isArray(v) && v.id && (v.numberTemplate || (Array.isArray(v.items) && "total" in v))

  /** Busca la factura en las props del componente y un nivel adentro (p. ej. props.data.invoice). */
  function facturaEn(props) {
    for (const v of Object.values(props)) {
      if (esFactura(v)) return v
      if (v && typeof v === "object" && !Array.isArray(v) && !v.$$typeof) {
        for (const w of Object.values(v)) if (esFactura(w)) return w
      }
    }
    return null
  }

  /** Busca la factura en el estado del componente (hooks useState: lista enlazada). */
  function facturaEnEstado(fibra) {
    let gancho = fibra.memoizedState
    for (let j = 0; gancho && typeof gancho === "object" && j < 40; j++, gancho = gancho.next) {
      const v = gancho.memoizedState
      if (esFactura(v)) return v
      if (v && typeof v === "object" && !Array.isArray(v) && !v.$$typeof) {
        const f = facturaEn(v)
        if (f) return f
      }
    }
    return null
  }

  document.addEventListener("civa-tirilla-pedir-id", (e) => {
    const desde = e.target
    if (!(desde instanceof Element)) return
    const clave = Object.keys(desde).find((k) => k.startsWith("__reactFiber"))
    let fibra = clave && desde[clave]
    for (let i = 0; fibra && i < 120; i++, fibra = fibra.return) {
      const props = fibra.memoizedProps
      const f = (props && typeof props === "object" && facturaEn(props)) || facturaEnEstado(fibra)
      if (f) {
        desde.setAttribute("data-civa-id", String(f.id))
        const numero = f.numberTemplate && f.numberTemplate.fullNumber
        if (numero) desde.setAttribute("data-civa-numero", numero)
        return
      }
    }
  })
})()

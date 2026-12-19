// Tirilla de 80 mm de una factura de Alegra.
// Se abre desde el botón «Imprimir tirilla» de la factura (tirilla-boton.js) con
// ?id=<id de la factura>&numero=<número que se ve en pantalla, opcional>.
// Lee la factura de la API de Alegra (solo GET) y arma la representación impresa, con el QR
// y el CAE de ARCA cuando es electrónica.

/* global TIRILLA_CUENTAS, qrcode */
;(async () => {
  "use strict"

  const params = new URLSearchParams(location.search)
  const id = (params.get("id") || "").replace(/\D/g, "")
  const numeroPantalla = (params.get("numero") || "").trim()
  const auto = params.get("auto") !== "0"
  // Dentro del recuadro que abre tirilla-boton.js sobre Alegra (iframe): sin barra propia;
  // al terminar de imprimir (o cancelar) le pide a Alegra que cierre el recuadro.
  // Se abre sobre Alegra (app.alegra.com) o sobre Alegra POS (pos.alegra.com).
  const ORIGENES = ["https://app.alegra.com", "https://pos.alegra.com"]
  const origenPadre = (location.ancestorOrigins && location.ancestorOrigins[0]) || ""
  const enRecuadro = params.get("modal") === "1" && window.parent !== window && ORIGENES.includes(origenPadre)
  const avisarAlegra = (accion) => window.parent.postMessage({ civaTirilla: accion }, origenPadre)
  if (enRecuadro) {
    document.documentElement.classList.add("en-recuadro")
    window.addEventListener("afterprint", () => avisarAlegra("cerrar"))
    window.addEventListener("message", (e) => {
      if (e.origin === origenPadre && e.data && e.data.civaTirilla === "imprimir") window.print()
    })
  }

  const $mensaje = document.getElementById("mensaje")
  const $ticket = document.getElementById("ticket")
  const $barra = document.getElementById("barra")

  // Chrome ignora `@page { size: 80mm auto }` y usa el papel elegido en su diálogo: si es más
  // corto que la tirilla, la parte en dos páginas y la impresora deja un hueco en el medio.
  // Antes de imprimir se fija la página al largo real del ticket (72 mm = ancho imprimible, así
  // CUPS no la escala), con tope en el papel más largo de la cola (3276 mm).
  const $pagina = document.head.appendChild(document.createElement("style"))
  function fijarLargoDePagina() {
    if ($ticket.hidden) return
    const mm = $ticket.getBoundingClientRect().height * 25.4 / 96
    const largo = Math.min(3276, Math.ceil(mm) + 4)
    $pagina.textContent = `@page { size: 72mm ${largo}mm; margin: 0; }`
  }
  window.addEventListener("beforeprint", fijarLargoDePagina)

  document.getElementById("imprimir").addEventListener("click", () => window.print())
  document.getElementById("cerrar").addEventListener("click", () => window.close())

  const pesos = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 2 })
  const num = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 3 })
  const $ = (n) => pesos.format(Number(n) || 0)
  const fecha = (s) => (/^\d{4}-\d{2}-\d{2}/.test(s || "") ? s.slice(0, 10).split("-").reverse().join("/") : s || "")
  const redondear = (n) => Math.round((Number(n) || 0) * 100) / 100

  function mensaje(texto, ...botones) {
    if (enRecuadro) avisarAlegra("mostrar") // hay algo que leer: Alegra muestra el recuadro
    $mensaje.hidden = false
    $mensaje.replaceChildren(texto, ...botones)
  }

  function el(tag, clase, ...hijos) {
    const e = document.createElement(tag)
    if (clase) e.className = clase
    for (const h of hijos) if (h !== null && h !== undefined && h !== "") e.append(h)
    return e
  }
  const fila = (izq, der, clase = "") => el("div", "fila " + clase, el("span", "", izq), el("span", "", der))
  const sep = () => el("div", "sep")

  const LETRAS = {
    INVOICE_A: { letra: "A", codigo: "001" },
    INVOICE_B: { letra: "B", codigo: "006" },
    INVOICE_C: { letra: "C", codigo: "011" },
    INVOICE_M: { letra: "M", codigo: "051" },
    INVOICE_X: { letra: "X", codigo: "" },
  }

  // ── Buscar la factura en las cuentas configuradas ────────────────────────

  if (!id) return mensaje("Falta el número interno de la factura.")
  const cuentas = (await TIRILLA_CUENTAS.leer()).filter((c) => c.email && c.token)
  const abrirOpciones = el("button", "", "Configurar cuentas")
  abrirOpciones.addEventListener("click", () => chrome.runtime.openOptionsPage())
  if (!cuentas.length) return mensaje("No hay cuentas de Alegra configuradas para la tirilla. ", abrirOpciones)

  const encontradas = []
  const errores = []
  await Promise.all(
    cuentas.map(async (cuenta) => {
      try {
        const { status, datos } = await TIRILLA_CUENTAS.get(cuenta, `/invoices/${id}`)
        if (status === 200 && datos && datos.id) encontradas.push({ cuenta, factura: datos })
        else if (status === 401 || status === 403) errores.push(`${cuenta.alias || cuenta.email}: credenciales inválidas`)
      } catch {
        errores.push(`${cuenta.alias || cuenta.email}: sin conexión con Alegra`)
      }
    }),
  )

  // El mismo id puede existir en las dos empresas: se desempata con el número que se ve en pantalla.
  let candidatas = encontradas
  if (numeroPantalla && candidatas.length > 1) {
    const coinciden = candidatas.filter((x) => x.factura.numberTemplate && x.factura.numberTemplate.fullNumber === numeroPantalla)
    if (coinciden.length) candidatas = coinciden
  }

  if (!candidatas.length) {
    return mensaje(
      `No se encontró la factura en las cuentas configuradas.${errores.length ? " " + errores.join(". ") + "." : ""} `,
      abrirOpciones,
    )
  }
  if (candidatas.length > 1) {
    return mensaje(
      "La factura existe en más de una cuenta. Seleccione cuál imprimir: ",
      ...candidatas.map((x) => {
        const b = el("button", "", `${x.cuenta.alias || x.cuenta.email} (${(x.factura.numberTemplate || {}).fullNumber || x.factura.id})`)
        b.addEventListener("click", () => mostrar(x.cuenta, x.factura))
        return b
      }),
    )
  }
  mostrar(candidatas[0].cuenta, candidatas[0].factura)

  /** Completa los códigos que faltan y dibuja la tirilla. */
  async function mostrar(cuenta, f) {
    await completarCodigos(cuenta, f)
    dibujar(cuenta, f)
  }

  /**
   * La factura guarda una copia del código de cada ítem, y a veces esa copia viene vacía
   * aunque el producto sí tenga código en Alegra. Para esos ítems se lee el código del
   * producto (de a 5 por vez, para no chocar con el límite de pedidos de Alegra).
   * Si la consulta falla, el ítem sale sin código.
   */
  async function completarCodigos(cuenta, f) {
    const codigo = (r) => String((r && r.reference) || r || "").trim()
    const faltan = [...new Set((f.items || []).filter((it) => it.id && !codigo(it.reference)).map((it) => it.id))]
    const encontrados = new Map()
    for (let i = 0; i < faltan.length; i += 5) {
      await Promise.all(
        faltan.slice(i, i + 5).map(async (itemId) => {
          try {
            const { status, datos } = await TIRILLA_CUENTAS.get(cuenta, `/items/${itemId}`)
            if (status === 200 && datos && codigo(datos.reference)) encontrados.set(itemId, codigo(datos.reference))
          } catch {
            // sin conexión: el ítem queda sin código
          }
        }),
      )
    }
    for (const it of f.items || []) if (!codigo(it.reference) && encontrados.has(it.id)) it.reference = encontrados.get(it.id)
  }

  // ── QR ───────────────────────────────────────────────────────────────────

  /**
   * QR para impresora térmica de 203 dpi (8 puntos por mm). Cada módulo ocupa un número
   * ENTERO de puntos de la impresora y se dibuja sin suavizado: si el tamaño no calza con
   * la grilla de la impresora, Chrome lo reescala, los bordes salen grises y la térmica los
   * imprime como puntos sueltos (QR ilegible). Lleva el margen blanco de 4 módulos que pide
   * el estándar.
   */
  function qrNitido(texto) {
    const PUNTOS_POR_MM = 8
    const MAX_MM = 56
    const MARGEN = 4
    // Corrección «L»: menos módulos para el mismo enlace, así cada uno sale más grande.
    // En papel térmico la impresión es pareja; lo que hace ilegible el QR es el módulo chico.
    const qr = qrcode(0, "L")
    qr.addData(texto)
    qr.make()
    const n = qr.getModuleCount()
    const total = n + MARGEN * 2
    const puntos = Math.max(3, Math.floor((MAX_MM * PUNTOS_POR_MM) / total))
    const lado = total * puntos
    const canvas = document.createElement("canvas")
    canvas.width = lado
    canvas.height = lado
    const ctx = canvas.getContext("2d")
    ctx.imageSmoothingEnabled = false
    ctx.fillStyle = "#fff"
    ctx.fillRect(0, 0, lado, lado)
    ctx.fillStyle = "#000"
    for (let f = 0; f < n; f++)
      for (let c = 0; c < n; c++) if (qr.isDark(f, c)) ctx.fillRect((c + MARGEN) * puntos, (f + MARGEN) * puntos, puntos, puntos)
    const img = document.createElement("img")
    img.className = "qr"
    img.alt = "QR de ARCA"
    img.src = canvas.toDataURL("image/png")
    img.style.width = img.style.height = `${lado / PUNTOS_POR_MM}mm`
    img.dataset.modulo = `${puntos / PUNTOS_POR_MM}mm`
    return img
  }

  // ── Dibujo ───────────────────────────────────────────────────────────────

  function dibujar(cuenta, f) {
    const nt = f.numberTemplate || {}
    const tipo = LETRAS[nt.subDocumentType] || { letra: "", codigo: "" }
    const esA = tipo.letra === "A" || tipo.letra === "M"
    const esX = tipo.letra === "X"
    const stamp = f.stamp || null
    const autorizada = !!(stamp && stamp.cae)
    const nodos = []

    // Emisor
    if (cuenta.logo) {
      const img = el("img", "logo")
      img.src = cuenta.logo
      img.alt = ""
      nodos.push(img)
    }
    if (cuenta.nombreFantasia) nodos.push(el("div", "c b grande", cuenta.nombreFantasia))
    nodos.push(el("div", "c b", cuenta.razonSocial || cuenta.alias))
    if (cuenta.cuit) nodos.push(el("div", "c", `CUIT: ${cuenta.cuit}`))
    if (cuenta.domicilio) nodos.push(el("div", "c", cuenta.domicilio))
    if (cuenta.condicionIva) nodos.push(el("div", "c", cuenta.condicionIva))
    if (cuenta.iibb) nodos.push(el("div", "c", `Ing. Brutos: ${cuenta.iibb}`))
    if (cuenta.inicioActividades) nodos.push(el("div", "c", `Inicio de actividades: ${cuenta.inicioActividades}`))
    nodos.push(sep())

    // Comprobante
    nodos.push(
      el(
        "div",
        "c",
        el("div", "b grande", esX ? "PRESUPUESTO / NO VÁLIDO COMO FACTURA" : "FACTURA"),
        tipo.letra && !esX ? el("div", "", el("span", "letra", tipo.letra)) : null,
        tipo.codigo ? el("div", "chico", `Cód. ${tipo.codigo}`) : null,
      ),
    )
    nodos.push(fila("N.º", nt.fullNumber || `${nt.prefix || ""}-${nt.number || ""}`, "b"))
    nodos.push(fila("Fecha", fecha(f.date)))
    if (f.dueDate && f.dueDate !== f.date) nodos.push(fila("Vencimiento", fecha(f.dueDate)))
    if (f.term) nodos.push(fila("Condición de venta", f.term))
    nodos.push(sep())

    // Cliente
    const c = f.client || {}
    nodos.push(el("div", "b", c.name || "Consumidor final"))
    if (c.identification) nodos.push(el("div", "", `${c.identificationType || "Doc."}: ${c.identification}`))
    if (c.ivaCondition && c.ivaCondition !== c.name) nodos.push(el("div", "", c.ivaCondition))
    const a = c.address || {}
    const dir = [a.address, a.city, a.province].filter((x) => x && x !== "-").join(", ")
    if (dir) nodos.push(el("div", "", dir))
    nodos.push(sep())

    // Ítems: en la A se muestran netos; en la B/C/X, con IVA incluido.
    const ivaPorTasa = new Map()
    for (const it of f.items || []) {
      const cant = Number(it.quantity) || 0
      const desc = Number(it.discount) || 0
      const neto = (Number(it.price) || 0) * cant * (1 - desc / 100)
      const impuestos = (it.tax || []).reduce((s, t) => s + (Number(t.amount) || 0), 0)
      for (const t of it.tax || []) {
        const tasa = Number(t.percentage) || 0
        ivaPorTasa.set(tasa, (ivaPorTasa.get(tasa) || 0) + (Number(t.amount) || 0))
      }
      const tasaTotal = (it.tax || []).reduce((s, t) => s + (Number(t.percentage) || 0), 0)
      const unit = (Number(it.price) || 0) * (esA ? 1 : 1 + tasaTotal / 100)
      const importe = esA ? neto : neto + impuestos
      // Código del producto: en la API viene como texto o como { reference }.
      const ref = String((it.reference && it.reference.reference) || it.reference || "").trim()
      const tasas = (it.tax || []).map((t) => `${num.format(Number(t.percentage) || 0)}%`).join(" + ")
      nodos.push(
        el(
          "div",
          "item",
          ref ? el("div", "b", ref) : null,
          el("div", "desc", it.name || it.description || ""),
          fila(
            `${num.format(cant)} x ${$(unit)}${desc ? ` (-${num.format(desc)}%)` : ""}${esA && tasas ? ` IVA ${tasas}` : ""}`,
            $(importe),
          ),
        ),
      )
    }
    nodos.push(sep())

    // Totales
    if (esA) {
      nodos.push(fila("Subtotal neto", $(redondear(f.subtotal) - redondear(f.discount))))
      for (const [tasa, monto] of [...ivaPorTasa].sort((x, y) => y[0] - x[0])) nodos.push(fila(`IVA ${num.format(tasa)}%`, $(monto)))
    } else if (f.discount) {
      nodos.push(fila("Descuento", `-${$(f.discount)}`))
    }
    nodos.push(fila("TOTAL", $(f.total), "b grande"))
    if (tipo.letra === "B") {
      // Ley 27.743: Régimen de Transparencia Fiscal al Consumidor.
      nodos.push(sep())
      nodos.push(el("div", "chico b", "Régimen de Transparencia Fiscal al Consumidor (Ley 27.743)"))
      nodos.push(fila("IVA contenido", $(f.tax), "chico"))
      nodos.push(fila("Otros impuestos nacionales indirectos", $(0), "chico"))
    }

    // Pagos
    const pagos = f.payments || []
    if (pagos.length) {
      nodos.push(sep())
      for (const p of pagos) nodos.push(fila(`Pago ${fecha(p.date)}`, $(p.amount), "chico"))
      if (Number(f.balance) > 0) nodos.push(fila("Saldo pendiente", $(f.balance), "chico"))
    }

    if (f.seller && f.seller.name) nodos.push(el("div", "chico", `Vendedor: ${f.seller.name}`))
    if (f.observations) nodos.push(el("div", "chico", f.observations))

    // Autorización de ARCA
    if (autorizada) {
      nodos.push(sep())
      if (stamp.fiscalQrUrl) {
        nodos.push(qrNitido(stamp.fiscalQrUrl))
      }
      nodos.push(fila("CAE", stamp.cae, "b"))
      nodos.push(fila("Vto. CAE", fecha(stamp.caeDueDate)))
      nodos.push(el("div", "c chico", "Comprobante autorizado por ARCA"))
    } else if (!esX && nt.isElectronic) {
      nodos.push(sep())
      nodos.push(el("div", "c b", "COMPROBANTE SIN CAE: NO VÁLIDO"))
    }

    $ticket.replaceChildren(...nodos)
    $ticket.hidden = false
    $mensaje.hidden = true
    $barra.hidden = enRecuadro
    document.getElementById("titulo").textContent = `${cuenta.alias || ""} · ${nt.fullNumber || f.id}`
    document.title = `Tirilla ${nt.fullNumber || f.id}`
    if (auto) {
      // Espera a que cargue el logo (puede venir del CDN de Alegra) antes de imprimir.
      const imgs = [...$ticket.querySelectorAll("img")].filter((i) => !i.complete)
      const listo = Promise.all(
        imgs.map(
          (i) =>
            new Promise((ok) => {
              i.addEventListener("load", ok, { once: true })
              i.addEventListener("error", ok, { once: true })
            }),
        ),
      )
      Promise.race([listo, new Promise((ok) => setTimeout(ok, 4000))]).then(() => setTimeout(() => {
        if (enRecuadro) avisarAlegra("imprimiendo")
        window.print()
      }, 200))
    }
  }
})()

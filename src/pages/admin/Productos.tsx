import { useEffect, useMemo, useState } from "react";
import { supabase } from "../../lib/supabase";
import type { Producto } from "../../types/entities";
import styles from "./Admin.module.css";

const EMOJIS = ["🥬", "🌿", "🌱", "🍃", "🥗", "🧅", "🫛", "🥦", "🍅", "🧄", "🫑", "🌾"];

// Los números se editan como texto: así el campo se puede vaciar sin que salte a 0.
type Fila = {
  nombre: string;
  detalle: string;
  precio: string;
  max: string;
  emoji: string;
  activo: boolean;
};

const VACÍO: Fila = { nombre: "", detalle: "", precio: "", max: "10", emoji: "🌿", activo: true };

const aFila = (p: Producto): Fila => ({
  nombre: p.nombre,
  detalle: p.detalle ?? "",
  precio: String(p.precio),
  max: String(p.max_por_producto),
  emoji: p.emoji ?? "🌿",
  activo: p.activo,
});

const normalizar = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();

const filasIguales = (a: Fila, b: Fila) =>
  a.nombre === b.nombre && a.detalle === b.detalle && a.precio.trim() === b.precio.trim() &&
  a.max.trim() === b.max.trim() && a.emoji === b.emoji && a.activo === b.activo;

/** Devuelve el mensaje de error o null si la fila es válida. */
const validar = (f: Fila): string | null => {
  if (!f.nombre.trim()) return "Falta el nombre";
  const precio = Number(f.precio.replace(",", "."));
  if (f.precio.trim() === "" || !Number.isFinite(precio) || precio < 0) return "Precio inválido";
  const max = Number(f.max);
  if (f.max.trim() === "" || !Number.isInteger(max) || max < 1 || max > 99) return "Máx. entre 1 y 99";
  return null;
};

const aPayload = (f: Fila) => ({
  nombre: f.nombre.trim(),
  detalle: f.detalle.trim(),
  precio: Number(f.precio.replace(",", ".")),
  max_por_producto: Number(f.max),
  emoji: f.emoji,
  activo: f.activo,
});

const formatPeso = (n: number) =>
  new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(n);

export function Productos() {
  const [productos, setProductos] = useState<Producto[]>([]);
  const [loading, setLoading] = useState(true);
  const [cambios, setCambios] = useState<Record<string, Fila>>({});
  const [busqueda, setBusqueda] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");

  // Edición masiva (se aplica a las filas filtradas, queda pendiente de guardar)
  const [masivoPrecio, setMasivoPrecio] = useState("");
  const [masivoMax, setMasivoMax] = useState("");
  const [masivoActivo, setMasivoActivo] = useState<"" | "si" | "no">("");

  // Nuevo producto
  const [mostrarNuevo, setMostrarNuevo] = useState(false);
  const [nuevo, setNuevo] = useState<Fila>(VACÍO);

  const cargar = async () => {
    setLoading(true);
    const { data } = await supabase.from("productos").select("*").order("activo", { ascending: false }).order("nombre");
    setProductos((data ?? []) as Producto[]);
    setLoading(false);
  };

  useEffect(() => { cargar(); }, []);

  const filaDe = (p: Producto) => cambios[p.id] ?? aFila(p);

  const editar = (p: Producto, patch: Partial<Fila>) => {
    setAviso("");
    setCambios((prev) => {
      const siguiente = { ...(prev[p.id] ?? aFila(p)), ...patch };
      const resto = { ...prev };
      if (filasIguales(siguiente, aFila(p))) delete resto[p.id];
      else resto[p.id] = siguiente;
      return resto;
    });
  };

  const filtrados = useMemo(() => {
    const q = normalizar(busqueda);
    if (!q) return productos;
    return productos.filter((p) => normalizar(`${p.nombre} ${p.detalle ?? ""}`).includes(q));
  }, [productos, busqueda]);

  const idsModificados = Object.keys(cambios);
  const errores = useMemo(() => {
    const out: Record<string, string> = {};
    for (const [id, f] of Object.entries(cambios)) {
      const e = validar(f);
      if (e) out[id] = e;
    }
    return out;
  }, [cambios]);
  const hayErrores = Object.keys(errores).length > 0;

  // Avisar antes de salir con cambios sin guardar
  useEffect(() => {
    if (idsModificados.length === 0) return;
    const handler = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [idsModificados.length]);

  const aplicarMasivo = () => {
    const patch: Partial<Fila> = {};
    if (masivoPrecio.trim() !== "") patch.precio = masivoPrecio.trim();
    if (masivoMax.trim() !== "") patch.max = masivoMax.trim();
    if (masivoActivo) patch.activo = masivoActivo === "si";
    if (Object.keys(patch).length === 0) return;
    for (const p of filtrados) editar(p, patch);
    setMasivoPrecio("");
    setMasivoMax("");
    setMasivoActivo("");
  };

  const guardarTodo = async () => {
    if (hayErrores || idsModificados.length === 0) return;
    setGuardando(true);
    setError("");
    const resultados = await Promise.all(
      idsModificados.map(async (id) => {
        const { error: err } = await supabase.from("productos").update(aPayload(cambios[id])).eq("id", id);
        return { id, err };
      })
    );
    const fallidos = resultados.filter((r) => r.err);
    // Conservar sólo los cambios que fallaron para poder reintentar
    setCambios((prev) => {
      const resto: Record<string, Fila> = {};
      for (const r of fallidos) if (prev[r.id]) resto[r.id] = prev[r.id];
      return resto;
    });
    if (fallidos.length > 0) {
      setError(`No se pudieron guardar ${fallidos.length} producto(s): ${fallidos[0].err!.message}`);
    } else {
      setAviso(`✓ ${resultados.length} producto(s) guardado(s)`);
    }
    setGuardando(false);
    cargar();
  };

  const descartar = () => { setCambios({}); setError(""); setAviso(""); };

  const crear = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = validar(nuevo);
    if (err) { setError(err); return; }
    setGuardando(true);
    setError("");
    const id = normalizar(nuevo.nombre).replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "");
    const { error: errIns } = await supabase.from("productos").insert({ ...aPayload(nuevo), id });
    setGuardando(false);
    if (errIns) { setError(errIns.message); return; }
    setNuevo(VACÍO);
    setMostrarNuevo(false);
    cargar();
  };

  const eliminar = async (p: Producto) => {
    const { count } = await supabase.from("cosecha_items").select("id", { count: "exact", head: true }).eq("producto_id", p.id);
    if ((count ?? 0) > 0) {
      setError(`"${p.nombre}" está en una o más cosechas. Quitalo de las cosechas antes de eliminar.`);
      return;
    }
    await supabase.from("productos").delete().eq("id", p.id);
    setCambios((prev) => { const r = { ...prev }; delete r[p.id]; return r; });
    cargar();
  };

  return (
    <div className={styles.paginaWide}>
      <div className={styles.paginaClientesTop}>
        <div className={styles.paginaHeaderRow} style={{ marginBottom: 0 }}>
          <h1 className={styles.paginaTitulo}>
            Productos <span className={styles.badge}>{filtrados.length}</span>
          </h1>
          {!mostrarNuevo && (
            <button className={styles.btnPrimario} onClick={() => { setNuevo(VACÍO); setError(""); setMostrarNuevo(true); }}>
              + Nuevo producto
            </button>
          )}
        </div>

        <input
          type="search"
          className={styles.input}
          placeholder="Buscar producto… (ej: lechuga)"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
        />

        {/* Edición masiva */}
        <div className={styles.prodMasivo}>
          <span className={styles.prodMasivoTitulo}>
            Cambiar {busqueda.trim() ? `los ${filtrados.length} filtrados` : `todos (${filtrados.length})`}:
          </span>
          <input
            className={styles.inputPeque}
            inputMode="decimal"
            placeholder="Precio $"
            value={masivoPrecio}
            onChange={(e) => setMasivoPrecio(e.target.value)}
          />
          <input
            className={styles.inputPeque}
            inputMode="numeric"
            placeholder="Máx."
            value={masivoMax}
            onChange={(e) => setMasivoMax(e.target.value)}
          />
          <select className={styles.inputPeque} value={masivoActivo} onChange={(e) => setMasivoActivo(e.target.value as "" | "si" | "no")}>
            <option value="">Estado…</option>
            <option value="si">Activo</option>
            <option value="no">Inactivo</option>
          </select>
          <button
            className={styles.btnSecundario}
            onClick={aplicarMasivo}
            disabled={filtrados.length === 0 || (!masivoPrecio.trim() && !masivoMax.trim() && !masivoActivo)}
            type="button"
          >
            Aplicar
          </button>
        </div>

        {/* Barra de guardado */}
        {(idsModificados.length > 0 || error || aviso) && (
          <div className={styles.prodGuardarBarra}>
            <span>
              {idsModificados.length > 0
                ? `${idsModificados.length} producto(s) con cambios sin guardar${hayErrores ? " — revisá los campos en rojo" : ""}`
                : aviso}
            </span>
            {idsModificados.length > 0 && (
              <div className={styles.editAcciones}>
                <button className={styles.btnSecundario} onClick={descartar} disabled={guardando} type="button">
                  Descartar
                </button>
                <button className={styles.btnPrimario} onClick={guardarTodo} disabled={guardando || hayErrores} type="button">
                  {guardando ? "Guardando…" : "Guardar todo"}
                </button>
              </div>
            )}
          </div>
        )}
        {error && !mostrarNuevo && <p className={styles.errorMsg}>{error}</p>}
      </div>

      {mostrarNuevo && (
        <section className={styles.card}>
          <h2 className={styles.cardTitulo}>Nuevo producto</h2>
          <form onSubmit={crear} className={styles.form}>
            <div className={styles.formFila}>
              <div className={styles.campo}>
                <label className={styles.label}>Nombre</label>
                <input type="text" className={styles.input} value={nuevo.nombre} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} required placeholder="Ej: Lechuga mantecosa" />
              </div>
              <div className={styles.campo}>
                <label className={styles.label}>Detalle</label>
                <input type="text" className={styles.input} value={nuevo.detalle} onChange={(e) => setNuevo({ ...nuevo, detalle: e.target.value })} placeholder="Ej: planta con raíz" />
              </div>
            </div>
            <div className={styles.formFila}>
              <div className={styles.campo}>
                <label className={styles.label}>Precio ($)</label>
                <input inputMode="decimal" className={styles.input} value={nuevo.precio} onChange={(e) => setNuevo({ ...nuevo, precio: e.target.value })} required />
              </div>
              <div className={styles.campo}>
                <label className={styles.label}>Máx. por pedido</label>
                <input inputMode="numeric" className={styles.input} value={nuevo.max} onChange={(e) => setNuevo({ ...nuevo, max: e.target.value })} required />
              </div>
            </div>
            <div className={styles.campo}>
              <label className={styles.label}>Emoji</label>
              <div className={styles.emojiGrid}>
                {EMOJIS.map((em) => (
                  <button key={em} type="button" className={`${styles.emojiBtn} ${nuevo.emoji === em ? styles.emojiBtnActivo : ""}`} onClick={() => setNuevo({ ...nuevo, emoji: em })}>
                    {em}
                  </button>
                ))}
              </div>
            </div>
            {error && <p className={styles.errorMsg}>{error}</p>}
            <div className={styles.formBotones}>
              <button type="submit" className={styles.btnPrimario} disabled={guardando}>
                {guardando ? "Guardando…" : "Crear producto"}
              </button>
              <button type="button" className={styles.btnSecundario} onClick={() => { setMostrarNuevo(false); setError(""); }}>
                Cancelar
              </button>
            </div>
          </form>
        </section>
      )}

      {loading ? (
        <p className={styles.estado}>Cargando productos…</p>
      ) : filtrados.length === 0 ? (
        <p className={styles.estado}>{productos.length === 0 ? "No hay productos todavía." : "Ningún producto coincide con la búsqueda."}</p>
      ) : (
        <div className={styles.prodTablaWrap}>
          <table className={styles.prodTabla}>
            <thead>
              <tr>
                <th style={{ width: "4.5rem" }}></th>
                <th>Nombre</th>
                <th>Detalle</th>
                <th style={{ width: "8rem" }}>Precio $</th>
                <th style={{ width: "5rem" }}>Máx.</th>
                <th style={{ width: "4.5rem" }}>Activo</th>
                <th style={{ width: "6rem" }}></th>
              </tr>
            </thead>
            <tbody>
              {filtrados.map((p) => {
                const f = filaDe(p);
                const modificado = !!cambios[p.id];
                const err = errores[p.id];
                return (
                  <tr key={p.id} className={`${modificado ? styles.prodFilaModificada : ""} ${!f.activo ? styles.prodFilaInactiva : ""}`}>
                    <td>
                      <select className={styles.prodCelda} value={f.emoji} onChange={(e) => editar(p, { emoji: e.target.value })} aria-label="Emoji">
                        {(EMOJIS.includes(f.emoji) ? EMOJIS : [f.emoji, ...EMOJIS]).map((em) => <option key={em} value={em}>{em}</option>)}
                      </select>
                    </td>
                    <td>
                      <input
                        className={`${styles.prodCelda} ${err === "Falta el nombre" ? styles.prodCeldaError : ""}`}
                        value={f.nombre}
                        onChange={(e) => editar(p, { nombre: e.target.value })}
                        aria-label="Nombre"
                      />
                    </td>
                    <td>
                      <input className={styles.prodCelda} value={f.detalle} onChange={(e) => editar(p, { detalle: e.target.value })} aria-label="Detalle" />
                    </td>
                    <td>
                      <input
                        className={`${styles.prodCelda} ${err === "Precio inválido" ? styles.prodCeldaError : ""}`}
                        inputMode="decimal"
                        value={f.precio}
                        onChange={(e) => editar(p, { precio: e.target.value })}
                        aria-label="Precio"
                        title={modificado ? `Antes: ${formatPeso(p.precio)}` : undefined}
                      />
                    </td>
                    <td>
                      <input
                        className={`${styles.prodCelda} ${err === "Máx. entre 1 y 99" ? styles.prodCeldaError : ""}`}
                        inputMode="numeric"
                        value={f.max}
                        onChange={(e) => editar(p, { max: e.target.value })}
                        aria-label="Máximo por pedido"
                      />
                    </td>
                    <td style={{ textAlign: "center" }}>
                      <input type="checkbox" checked={f.activo} onChange={(e) => editar(p, { activo: e.target.checked })} aria-label="Activo" />
                    </td>
                    <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                      {modificado && (
                        <button
                          className={styles.btnEditInline}
                          onClick={() => setCambios((prev) => { const r = { ...prev }; delete r[p.id]; return r; })}
                          title="Deshacer cambios de esta fila"
                          type="button"
                        >
                          ↩
                        </button>
                      )}
                      <button className={styles.btnDanger} onClick={() => eliminar(p)} type="button" title="Eliminar">
                        🗑
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { API_ROOT } from "../lib/api";

const GRUPOS_CITAS = [
  { titulo: "Pendientes", estados: ["pendiente"], clase: "pendientes", vacio: "No tienes citas pendientes." },
  { titulo: "Confirmadas y en curso", estados: ["confirmada", "en_curso"], clase: "confirmadas", vacio: "No tienes citas confirmadas o en curso." },
  { titulo: "Finalizadas", estados: ["finalizada"], clase: "finalizadas", vacio: "Aún no tienes citas finalizadas." },
  { titulo: "Canceladas", estados: ["cancelada"], clase: "canceladas", vacio: "No tienes citas canceladas." },
];

function fechaLegible(valor) {
  if (!valor) return "Fecha no disponible";
  const fecha = new Date(`${String(valor).slice(0, 10)}T12:00:00`);
  if (Number.isNaN(fecha.getTime())) return "Fecha no disponible";
  return fecha.toLocaleDateString("es-CO", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

function pagoReserva(cita) {
  const pago = cita.reservasPago?.find((item) => item.estado === "aprobado");
  return pago ? `$${Number(pago.monto_reserva || 0).toLocaleString("es-CO")} COP` : "Sin reserva online";
}

export function MisCitas() {
  const [citas, setCitas] = useState([]);
  const [mensaje, setMensaje] = useState("");
  const [cargando, setCargando] = useState(true);
  const [cancelandoId, setCancelandoId] = useState(null);
  const navigate = useNavigate();
  const location = useLocation();
  const perfilId = new URLSearchParams(location.search).get("perfilId");
  const perfilPath = (path) => perfilId ? `${path}?perfilId=${encodeURIComponent(perfilId)}` : path;

  async function obtenerCitas() {
    setCargando(true);
    try {
      const response = await fetch(`${API_ROOT}/inser/cliente`, {
        method: "GET",
        credentials: "include",
        cache: "no-store",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || "No se pudieron cargar tus citas.");
      setCitas(Array.isArray(data) ? data : []);
      setMensaje("");
    } catch (error) {
      setMensaje(error.message || "No pudimos cargar tus citas. Inténtalo de nuevo.");
    } finally {
      setCargando(false);
    }
  }

  async function cancelarSuCita(cita) {
    if (cancelandoId !== null) return;
    setCancelandoId(cita.id);
    setMensaje("");
    try {
      const response = await fetch(`${API_ROOT}/inser/cliente/cancelar/${cita.id}`, {
        method: "PUT",
        credentials: "include",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || "No se pudo cancelar la cita.");
      setMensaje(data.message || "Cita cancelada correctamente.");
      await obtenerCitas();
    } catch (error) {
      setMensaje(error.message || "No pudimos cancelar la cita. Inténtalo de nuevo.");
    } finally {
      setCancelandoId(null);
    }
  }

  useEffect(() => { void obtenerCitas(); }, []);

  useEffect(() => {
    if (!mensaje) return undefined;
    const timer = window.setTimeout(() => setMensaje(""), 4000);
    return () => window.clearTimeout(timer);
  }, [mensaje]);

  return (
    <main className="mis-citas-container">
      <div className="mis-citas-card mis-citas-organizadas">
        <header className="mis-citas-header">
          <div>
            <span className="mis-citas-eyebrow">JC Alta Peluquería</span>
            <h1 className="tabla-title">Mis citas</h1>
            <p>Consulta tus reservas organizadas por estado.</p>
          </div>
          <button className="mis-citas-agendar" type="button" onClick={() => navigate(perfilPath("/cita"))}>
            Agendar una cita
          </button>
        </header>

        {mensaje && <div className="mensaje-cita" role="status">{mensaje}</div>}
        {cargando ? (
          <p className="mis-citas-vacio" role="status">Cargando tus citas…</p>
        ) : citas.length === 0 ? (
          <p className="mis-citas-vacio">Aún no tienes citas. Cuando reserves, aparecerán aquí.</p>
        ) : (
          <div className="mis-citas-grupos">
            {GRUPOS_CITAS.map((grupo) => {
              const citasGrupo = citas.filter((cita) => grupo.estados.includes(String(cita.estado || "").toLowerCase()));
              return (
                <section className={`mis-citas-grupo ${grupo.clase}`} key={grupo.clase} aria-labelledby={`mis-citas-${grupo.clase}`}>
                  <header className="mis-citas-grupo-header">
                    <div>
                      <h2 id={`mis-citas-${grupo.clase}`}>{grupo.titulo}</h2>
                      <p>{citasGrupo.length} {citasGrupo.length === 1 ? "cita" : "citas"}</p>
                    </div>
                    <span className="mis-citas-grupo-contador">{String(citasGrupo.length).padStart(2, "0")}</span>
                  </header>

                  {citasGrupo.length === 0 ? (
                    <p className="mis-citas-vacio-grupo">{grupo.vacio}</p>
                  ) : (
                    <div className="mis-citas-lista">
                      {citasGrupo.map((cita) => {
                        const estado = String(cita.estado || "").toLowerCase();
                        const puedeModificar = ["pendiente", "confirmada"].includes(estado);
                        return (
                          <article className="mis-cita-card" key={cita.id}>
                            <div className="mis-cita-card-top">
                              <span className={`mis-cita-estado ${grupo.clase}`}>
                                {estado === "en_curso" ? "En curso" : estado.charAt(0).toUpperCase() + estado.slice(1)}
                              </span>
                              <span className="mis-cita-fecha">{fechaLegible(cita.fecha)} · {String(cita.hora || "").slice(0, 5)}</span>
                            </div>
                            <h3>{cita.Servicio?.nombre || "Servicio"}</h3>
                            <div className="mis-cita-detalles">
                              <span><small>Profesional</small><strong>{cita.empleado?.nombre || "Sin asignar"}</strong></span>
                              <span><small>Reserva online</small><strong>{pagoReserva(cita)}</strong></span>
                            </div>
                            {puedeModificar && (
                              <div className="mis-cita-acciones">
                                <button type="button" className="mis-cita-reprogramar" onClick={() => navigate(perfilPath(`/reprogramar/${cita.id}`))}>
                                  Reprogramar
                                </button>
                                <button type="button" className="mis-cita-cancelar" onClick={() => cancelarSuCita(cita)} disabled={cancelandoId !== null}>
                                  {cancelandoId === cita.id ? "Cancelando…" : "Cancelar cita"}
                                </button>
                              </div>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}

export default MisCitas;

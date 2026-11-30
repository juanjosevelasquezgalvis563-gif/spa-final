import {Router} from "express";
import reportesRoutes from "./reportes.js";
import {
    registro,
} from "../controllers/RegistroController.js";
import {
    actualizarDatos,
    obtenerDatosActualizacion,
    solicitarCodigoActualizacion
} from "../controllers/RegistroController.js";
import {login, me,loginGoogle} from "../controllers/LoginController.js";

import {middleware} from "../middlewares/middleware.js";



import {empleado, resenasEmpleado} from "../controllers/EmpleadoController.js";
import { middlewareEmpleado } from "../middlewares/middlewareEmpleado.js";
import { comfirmarCita } from "../controllers/EmpleadoController.js";
import { comenzarCita } from "../controllers/EmpleadoController.js";
import { finalizarCita } from "../controllers/EmpleadoController.js";
import { cancelarCita } from "../controllers/EmpleadoController.js";
import { citasHoy } from "../controllers/EmpleadoController.js";
import {citasPendientesEmpleado} from "../controllers/EmpleadoController.js";
import {citasFinalizadasEmpleado} from "../controllers/EmpleadoController.js";
import {citaRealizarEmpleado} from "../controllers/EmpleadoController.js";

import { servicios, empleadosDisponibles } from "../controllers/ClienteController.js"
import { obtenerCliente} from "../controllers/ClienteController.js";
import {cancelarSuCita} from "../controllers/ClienteController.js";
import { actualizarCita } from "../controllers/ClienteController.js";
import { cantidadDeCitas } from "../controllers/ClienteController.js";
import {citasPendientes} from "../controllers/ClienteController.js"
import { citasConfirmadas } from "../controllers/ClienteController.js";
import {citasFinalizadas} from "../controllers/ClienteController.js";
import { CitaRealizar } from "../controllers/ClienteController.js";
import { ultimasCitas } from "../controllers/ClienteController.js";
import { middlewareCliente } from "../middlewares/middlewareCliente.js";
import { crearResena } from "../controllers/ReseñaController.js";
import { obtenerResenas } from "../controllers/ReseñaController.js";
import { obtenerResenasPublicas } from "../controllers/ReseñaController.js";
import { obtenerFidelizacion,canjearDescuento } from "../controllers/FidelizacionController.js";
import { obtenerCitasParaResena } from "../controllers/ClienteController.js";
import { citasParaDescuento } from "../controllers/ClienteController.js";
import { solicitarReprogramacion, listarReprogramacionesEmpleado, aceptarReprogramacion, proponerReprogramacion, aceptarPropuestaCliente, listarPropuestasCliente } from "../controllers/ReprogramacionController.js";


import {admin} from "../controllers/AdminController.js";
import { crearUsuarioAdmin } from "../controllers/AdminController.js";
import {middlewareAdmin} from "../middlewares/middlewareAdmin.js";
import { productosAdmin } from "../controllers/AdminController.js";
import { productosCatalogo } from "../controllers/AdminController.js";
import { productosCreate } from "../controllers/AdminController.js";
import {productosUpdate} from "../controllers/AdminController.js";
import { descontarStockProducto } from "../controllers/AdminController.js";
import { productosDelete } from "../controllers/AdminController.js";
import { comprasAdmin } from "../controllers/AdminController.js";
import { historialCompras } from "../controllers/AdminController.js";
import { perfilesAdmin, activarPerfilAdmin } from "../controllers/AdminController.js";
import { citasFinalizadasParaPago, registrarPago} from "../controllers/AdminController.js";
import {historialPagos} from "../controllers/AdminController.js";
import {
    crearPagoReserva,
    obtenerEstadoPagoReserva,
    recibirEventoWompi
} from "../controllers/PagoReservaController.js";



import { forgotPassword } from "../controllers/RecuperaPassword.js";
import { resetPassword } from "../controllers/RecuperaPassword.js";
import {
    forgotPasswordIpLimiter,
    forgotPasswordEmailLimiter
} from "../middlewares/rateLimiter.js";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { authCookieOptions } from "../config/cookies.js";
import { cargarImagenProducto } from "../middlewares/productImageUpload.js";




const router = Router();



const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: "draft-8",
    legacyHeaders: false,

    keyGenerator: (req) => {
        const email = typeof req.body?.email === "string"
            ? req.body.email.trim().toLowerCase()
            : "";

        if (email) {
            return `login:${email}`;
        }

        return `login:${ipKeyGenerator(req.ip)}`;
    },

    skipSuccessfulRequests: true,

    message: {
        message: "Has superado los 5 intentos de inicio de sesión. Intenta nuevamente en 15 minutos."
    }
});


const captchaLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: true,
    message: { message: "Demasiadas verificaciones. Intenta de nuevo más tarde." }
});

const registroLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    message: { message: "Demasiados intentos de registro. Intenta de nuevo en 15 minutos." }
});

const registroCorreoLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 3,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => {
        const email = req.body?.email;
        return typeof email === "string" && email.trim()
            ? `email:${email.trim().toLowerCase()}`
            : ipKeyGenerator(req.ip);
    },
    message: { message: "Demasiados códigos solicitados para este correo. Intenta de nuevo más tarde." }
});

const registroCodigoLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: "Demasiados intentos de confirmación. Intenta de nuevo más tarde." }
});

const actualizarCodigoLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => `actualizar-datos:${req.user?.id || ipKeyGenerator(req.ip)}`,
    message: { message: "Pediste varios códigos. Inténtalo de nuevo más tarde." }
});

const carritoActionLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    message: { message: "Demasiados intentos de compra. Inténtalo más tarde." }
});


router.post('/registrar', captchaLimiter, registroLimiter, registro);
router.post('/registrar/verificar', registroCodigoLimiter );
router.post('/registrar/reenviar-codigo', registroCorreoLimiter);
router.get('/actualizar-datos',middleware,obtenerDatosActualizacion);
router.post('/actualizar-datos/codigo',middleware,actualizarCodigoLimiter,solicitarCodigoActualizacion);
router.put('/registrarr',middleware,actualizarDatos);


router.post('/login',loginLimiter, login);
router.post('/auth/google', loginGoogle);
router.get('/me', middleware, me);
router.post("/logout", (req, res) => {
    res.clearCookie("token", authCookieOptions);
    res.clearCookie("adminPerfil", authCookieOptions);

    res.json({
        message: "sesión cerrada"
    });
});


router.get('/cliente/servicios',middlewareCliente,servicios);
router.get('/cliente/empleados', middlewareCliente, empleadosDisponibles);
router.get('/cliente/productos', middlewareCliente, productosCatalogo);
router.post('/cliente', middlewareCliente, carritoActionLimiter, crearPagoReserva);
router.get('/cliente',middlewareCliente, obtenerCliente);
router.get('/cliente/reserva/:referencia', middlewareCliente, obtenerEstadoPagoReserva);
router.put('/cliente/cancelar/:id',middlewareCliente,cancelarSuCita);
router.put('/cliente/actualizar/:id',middlewareCliente,solicitarReprogramacion);
router.get('/cliente/reprogramaciones',middlewareCliente,listarPropuestasCliente);
router.put('/cliente/reprogramaciones/:id/aceptar',middlewareCliente,aceptarPropuestaCliente);
router.get('/cliente/cantidadCitas',middlewareCliente,cantidadDeCitas);
router.get('/cliente/citasPendientes',middlewareCliente,citasPendientes);
router.get('/cliente/citasComfirmadas',middlewareCliente,citasConfirmadas);
router.get('/cliente/citasFinalizadas',middlewareCliente,citasFinalizadas);
router.get('/cliente/citaRealizar',middlewareCliente,CitaRealizar);
router.get('/cliente/ultimasCitas',middlewareCliente,ultimasCitas);
router.post("/cliente/resenas", middlewareCliente, crearResena);
router.get("/cliente/resenas",middlewareCliente, obtenerResenas);
router.get("/cliente/resenas/publicas", middlewareCliente, obtenerResenasPublicas);
router.get("/cliente/fidelizacion", middlewareCliente, obtenerFidelizacion);
router.get("/cliente/citasParaResena",middlewareCliente,obtenerCitasParaResena);

router.get(
    "/cliente/fidelizacion",
    middlewareCliente,
    obtenerFidelizacion
);

router.post(
    "/cliente/fidelizacion/canjear",
    middlewareCliente,
    canjearDescuento
);

router.get(
    "/cliente/citasParaDescuento",
    middlewareCliente,
    citasParaDescuento
);


router.get('/empleado',middlewareEmpleado,empleado);
router.get('/empleado/resenas',middlewareEmpleado,resenasEmpleado);
router.get('/empleado/reprogramaciones',middlewareEmpleado,listarReprogramacionesEmpleado);
router.put('/empleado/reprogramaciones/:id/aceptar',middlewareEmpleado,aceptarReprogramacion);
router.put('/empleado/reprogramaciones/:id/proponer',middlewareEmpleado,proponerReprogramacion);
router.put('/empleado/comfirmar/:id',middlewareEmpleado,comfirmarCita);
router.put('/empleado/comenzar/:id',middlewareEmpleado,comenzarCita);
router.put('/empleado/finalizar/:id',middlewareEmpleado,finalizarCita);
router.put('/empleado/cancelar/:id',middlewareEmpleado,cancelarCita);
router.get('/empleado/citasHoy',middlewareEmpleado,citasHoy);
router.get('/empleado/citasPendientesEmpleado',middlewareEmpleado,citasPendientesEmpleado);
router.get('/empleado/citasFinalizadasEmpleado',middlewareEmpleado,citasFinalizadasEmpleado);
router.get('/empleado/citaRealizarEmpleado',middlewareEmpleado,citaRealizarEmpleado);
router.get('/empleado/citasFinalizadasPago', middlewareEmpleado, citasFinalizadasParaPago);
router.post('/empleado/registrarPago', middlewareEmpleado, registrarPago);

router.get('/administrador',middlewareAdmin,admin);
router.post('/administrador/usuarios', middlewareAdmin, crearUsuarioAdmin);
router.get('/administrador/perfiles',middlewareAdmin,perfilesAdmin);
router.post('/administrador/perfil-activo',middlewareAdmin,activarPerfilAdmin);
router.get('/administrador/productos',middlewareAdmin,productosAdmin);
router.post('/administrador/productos',middlewareAdmin,cargarImagenProducto,productosCreate);
router.put('/administrador/productos/:id',middlewareAdmin,productosUpdate);
router.put('/administrador/productos/:id/descontar-stock',middlewareAdmin,descontarStockProducto);
router.delete('/administrador/productos/:id',middlewareAdmin,productosDelete);
router.post('/administrador/compras',middlewareAdmin,comprasAdmin);
router.get('/administrador/historialCompras',middlewareAdmin,historialCompras);
router.get('/administrador/citasFinalizadasPago', middlewareAdmin, citasFinalizadasParaPago);
router.post('/administrador/registrarPago', middlewareAdmin, registrarPago);
router.get('/administrador/historialPagos',middlewareAdmin,historialPagos);
router.use('/administrador/reportes', middlewareAdmin, reportesRoutes);


router.post('/wompi/webhook', recibirEventoWompi);






router.post(
    "/forgot-password",
    forgotPasswordEmailLimiter,
    forgotPasswordIpLimiter,
    forgotPassword
);

router.post("/reset-password", resetPassword);




export default router;


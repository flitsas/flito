---
resumen: Qué secciones lleva cada informe a cliente, si hay que revisarlo antes de entregarlo y si se puede programar.
palabras_clave:
  - modelo de informe
  - secciones del informe
  - indicadores clave
  - requiere revisión
consultas:
  - cómo creo un modelo de informe
  - qué secciones puede llevar un informe
  - por qué no puedo quitar la portada
  - qué pasa con los informes si elimino un modelo
version: 1.1
fecha: 2026-12-11
---
## Qué es

La pantalla donde se definen los **modelos** de los informes a clientes: qué secciones lleva el PDF, qué indicadores clave muestra, si el informe tiene que revisarse antes de entregarlo y si se podrá programar.

## Para quién

Administrador (Operaciones). Quien solo tiene permiso de consulta ve los modelos en lectura, con el botón **Ver**.

## Cómo se entra

En la barra de navegación, pulse **Operaciones** y, en el panel que se abre, el ítem **Modelos de informe**. También puede pulsar **Ctrl + K** (**Command + K** en Mac) y escribir «Modelos de informe».

## Pasos

1. Pulse **Nuevo modelo**, o la fila de un modelo para editarlo. Se abre un panel a la derecha.
2. Escriba el **Nombre**. No puede repetir el de otro modelo.
3. En **Secciones del PDF**, marque las que quiere. La **Portada** siempre sale. Las secciones salen en el orden de la lista.
4. Si marca **Indicadores clave**, elija al menos un indicador en el grupo **Indicadores clave**.
5. Encienda **Requiere revisión** si el informe debe quedar **Por revisar** hasta que alguien lo confirme. Encienda **Permite programación** si se podrá usar para informes automáticos.
6. Pulse **Crear modelo** o **Guardar cambios**.
7. Para eliminar un modelo, abra el menú de su fila y elija **Eliminar**. El aviso dice cuántas programaciones lo usan (esas quedan sin modelo hasta que les asigne otro); confirme con **Eliminar modelo**.

> [!NOTA]
> Los cambios de un modelo aplican a los informes que se generen desde ahora. Los informes ya generados guardan una copia del modelo y no cambian.

> [!IMPORTANTE]
> No se puede apagar **Permite programación** si alguna programación usa el modelo: primero cámbiela de modelo.

## Estados

- **Cargando:** la tabla muestra filas grises.
- **Error:** «No pudimos cargar los modelos. Intente de nuevo.» con **Reintentar**.
- **Vacío:** «Todavía no hay modelos de informe.»
- **Lleno:** cada modelo con sus secciones, si requiere revisión, si permite programación y cuándo se actualizó.

## Qué no hace

- No permite cambiar el orden de las secciones ni quitar la portada.
- No muestra datos por persona: ninguna sección lleva nombres de gestores.
- Eliminar un modelo no borra los informes que ya se generaron con él.

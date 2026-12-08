import type { Currency, Customer, Order, OrderStatus, Supplier } from '../types/erp';
import { formatMoney } from './format';

export type WhatsAppLang = 'es' | 'en';

export interface WhatsAppTemplate {
  id: string;
  label: { es: string; en: string };
  build: (lang: WhatsAppLang) => string;
}

export function cleanPhoneForWhatsApp(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10 && digits.startsWith('3')) {
    return `57${digits}`;
  }
  return digits;
}

export function buildWhatsAppUrl(phone: string, message: string): string {
  const cleaned = cleanPhoneForWhatsApp(phone);
  const encoded = encodeURIComponent(message);
  return cleaned ? `https://wa.me/${cleaned}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export function getDefaultTemplateIdForOrderStatus(status: OrderStatus): string {
  switch (status) {
    case 'COTIZACION':
      return 'quote_send';
    case 'PENDIENTE_DISENO':
      return 'design_approval';
    case 'DISENO_APROBADO':
      return 'order_confirm';
    case 'EN_GRABADO':
    case 'CONTROL_CALIDAD':
      return 'in_production';
    case 'LISTO_ENTREGA':
      return 'ready_pickup';
    case 'ENTREGADO':
      return 'delivered_thanks';
    case 'CANCELADO':
      return 'order_cancelled';
    default:
      return 'order_confirm';
  }
}

export function getCustomerOrderTemplates(
  customer: Customer | undefined,
  order: Order,
  businessName: string,
  currency: Currency,
  exchangeRate: number
): WhatsAppTemplate[] {
  const name = customer?.name || 'Cliente';
  const total = formatMoney(order.total_amount, currency, exchangeRate);
  const paid = formatMoney(order.paid_amount, currency, exchangeRate);
  const deposit50 = formatMoney(Math.round(order.total_amount * 0.5), currency, exchangeRate);
  const balance = formatMoney(Math.max(0, order.total_amount - order.paid_amount), currency, exchangeRate);

  return [
    {
      id: 'quote_send',
      label: { es: 'Envío de cotización', en: 'Send quote' },
      build: (lang) =>
        lang === 'es'
          ? `¡Hola ${name}! Te saludamos de *${businessName}*. Te compartimos la cotización *COT-${order.folio.replace('INS-', '')}* por un valor total de *${total}*. Para reservar tus productos e iniciar diseño requerimos un anticipo del 50% (*${deposit50}*). ¿Deseas confirmarla?`
          : `Hello ${name}! Greetings from *${businessName}*. Here is your quote *COT-${order.folio.replace('INS-', '')}* for a total of *${total}*. To reserve stock and start design we require a 50% deposit (*${deposit50}*). Would you like to confirm?`,
    },
    {
      id: 'order_confirm',
      label: { es: 'Confirmación y anticipo', en: 'Order confirmed' },
      build: (lang) =>
        lang === 'es'
          ? `¡Hola ${name}! En *${businessName}* confirmamos tu pedido *${order.folio}* por *${total}* (Anticipo recibido: *${paid}*, Saldo pendiente: *${balance}*). ¡Gracias por tu confianza!`
          : `Hello ${name}! At *${businessName}* we confirm your order *${order.folio}* for *${total}* (Deposit received: *${paid}*, Balance due: *${balance}*). Thank you for your trust!`,
    },
    {
      id: 'design_approval',
      label: { es: 'Aprobación de diseño', en: 'Design approval' },
      build: (lang) =>
        lang === 'es'
          ? `Hola ${name}, en *${businessName}* ya tenemos listo el diseño previo para tu pedido *${order.folio}*. Por favor revísalo y confírmanos si podemos pasar a grabado láser.`
          : `Hi ${name}, at *${businessName}* your design proof for order *${order.folio}* is ready. Please review and confirm so we can proceed with laser engraving.`,
    },
    {
      id: 'in_production',
      label: { es: 'En producción láser', en: 'In laser production' },
      build: (lang) =>
        lang === 'es'
          ? `¡Hola ${name}! Tu pedido *${order.folio}* en *${businessName}* ya se encuentra *en proceso de grabado láser* y control de calidad. Te avisaremos apenas esté listo para entrega.`
          : `Hi ${name}! Your order *${order.folio}* at *${businessName}* is now *in laser engraving production* and quality check. We will notify you as soon as it is ready!`,
    },
    {
      id: 'ready_pickup',
      label: { es: 'Listo para entrega', en: 'Ready for pickup' },
      build: (lang) =>
        lang === 'es'
          ? `¡Buenas noticias ${name}! Tu pedido *${order.folio}* en *${businessName}* ya está grabado y *listo para entrega*. Saldo pendiente: *${balance}*. ¿En qué horario pasas a recogerlo o coordinamos el domicilio?`
          : `Great news ${name}! Your order *${order.folio}* at *${businessName}* is engraved and *ready for pickup/delivery*. Balance due: *${balance}*. Let us know what time works best for you!`,
    },
    {
      id: 'shipping_tracking',
      label: { es: 'Envío en camino / Guía', en: 'Shipped / Tracking' },
      build: (lang) =>
        lang === 'es'
          ? `¡Hola ${name}! Tu pedido *${order.folio}* de *${businessName}* acaba de ser despachado. Transportadora: [Nombre] · Número de guía: [Guía]. ¡Quedamos atentos cuando lo recibas!`
          : `Hello ${name}! Your order *${order.folio}* from *${businessName}* has just been shipped. Carrier: [Carrier] · Tracking #: [Tracking]. Let us know once it arrives!`,
    },
    {
      id: 'payment_reminder',
      label: { es: 'Recordatorio de saldo', en: 'Balance reminder' },
      build: (lang) =>
        lang === 'es'
          ? `Hola ${name}, te escribimos de *${businessName}* respecto al pedido *${order.folio}*. Tienes un saldo pendiente de *${balance}*. Quedamos atentos para coordinar el pago.`
          : `Hello ${name}, reaching out from *${businessName}* regarding order *${order.folio}*. There is a remaining balance of *${balance}*. Please let us know when you'd like to settle it.`,
    },
    {
      id: 'liked_product',
      label: { es: '¿Te gustó el producto?', en: 'Product satisfaction' },
      build: (lang) =>
        lang === 'es'
          ? `¡Hola ${name}! Te saludamos de *${businessName}*. Queríamos saber qué tal te pareció tu producto personalizado del pedido *${order.folio}* y si te gustó el acabado del grabado láser. ¡Tu opinión es muy importante para nosotros!`
          : `Hi ${name}! Greetings from *${businessName}*. We wanted to check in and ask how you liked your custom product from order *${order.folio}* and the laser engraving finish. Your feedback means a lot to us!`,
    },
    {
      id: 'delivered_thanks',
      label: { es: 'Entregado / Post-venta', en: 'Delivered / Thanks' },
      build: (lang) =>
        lang === 'es'
          ? `¡Gracias por tu compra ${name}! Esperamos que disfrutes tu pedido *${order.folio}* de *${businessName}*. Si te gustó el grabado, nos ayudaría mucho una foto o recomendación. ¡Estamos a la orden!`
          : `Thank you for your purchase ${name}! We hope you love your order *${order.folio}* from *${businessName}*. Feel free to share a photo or reach out anytime for future custom items!`,
    },
    {
      id: 'order_cancelled',
      label: { es: 'Cancelación / Novedad', en: 'Cancellation notice' },
      build: (lang) =>
        lang === 'es'
          ? `Hola ${name}, te confirmamos desde *${businessName}* que el pedido *${order.folio}* fue cancelado según lo conversado. Si hay algún saldo a favor o reprogramación, por favor indícanos por este medio.`
          : `Hello ${name}, we confirm from *${businessName}* that order *${order.folio}* has been cancelled as discussed. Please let us know if you need any refund coordination or rescheduling.`,
    },
  ];
}

export function getCustomerDirectTemplates(
  customer: Customer,
  businessName: string
): WhatsAppTemplate[] {
  return [
    {
      id: 'liked_product_direct',
      label: { es: '¿Te gustó el producto?', en: 'Product satisfaction' },
      build: (lang) =>
        lang === 'es'
          ? `¡Hola ${customer.name}! Te saludamos de *${businessName}*. Queríamos preguntarte si te gustó tu producto personalizado y cómo ha sido tu experiencia con el grabado láser. ¡Quedamos súper atentos a tus comentarios!`
          : `Hi ${customer.name}! Greetings from *${businessName}*. We wanted to ask if you liked your custom product and how your experience with the laser engraving has been. We'd love to hear your thoughts!`,
    },
    {
      id: 'greeting',
      label: { es: 'Saludo y catálogo', en: 'Greeting & catalog' },
      build: (lang) =>
        lang === 'es'
          ? `¡Hola ${customer.name}! Te saludamos de *${businessName}*. Tenemos nuevos termos y artículos personalizables con grabado láser disponibles. ¿Te gustaría cotizar algún pedido?`
          : `Hello ${customer.name}! Greetings from *${businessName}*. We have new laser-engraved tumblers and custom items available. Would you like a quote for a new order?`,
    },
    {
      id: 'promo',
      label: { es: 'Promoción / Descuento', en: 'Promo / Discount' },
      build: (lang) =>
        lang === 'es'
          ? `¡Hola ${customer.name}! En *${businessName}* tenemos precios especiales por volumen y regalos corporativos esta semana. Si necesitas termos personalizados para tu equipo o evento, escríbenos y te cotizamos.`
          : `Hi ${customer.name}! At *${businessName}* we have special bulk and corporate gift pricing this week. Let us know if you need custom laser-engraved tumblers for your team or event!`,
    },
    {
      id: 'reactivation',
      label: { es: 'Reactivación de cliente', en: 'Customer reactivation' },
      build: (lang) =>
        lang === 'es'
          ? `¡Hola ${customer.name}! Hace tiempo no sabemos de ti en *${businessName}*. Queríamos contarte que llegaron nuevos colores de termos 20 oz y 30 oz listos para personalizar con tu marca o nombre.`
          : `Hello ${customer.name}! It's been a while since we last heard from you at *${businessName}*. We just restocked new 20 oz and 30 oz tumbler colors ready to customize!`,
    },
    {
      id: 'special_date',
      label: { es: 'Fecha especial / Evento', en: 'Special date / Event' },
      build: (lang) =>
        lang === 'es'
          ? `Hola ${customer.name}, te saludamos de *${businessName}*. Se acercan fechas especiales y es el momento ideal para apartar tus termos grabados personalizados con anticipación. ¿Cuántas unidades te gustaría cotizar?`
          : `Hi ${customer.name}, greetings from *${businessName}*. Special dates are around the corner — a great time to reserve custom engraved tumblers in advance. How many units would you like quoted?`,
    },
    {
      id: 'followup',
      label: { es: 'Seguimiento y referidos', en: 'Follow-up & referrals' },
      build: (lang) =>
        lang === 'es'
          ? `Hola ${customer.name}, esperamos que estés disfrutando tus productos de *${businessName}*. Recuerda que si nos recomiendas con amigos o empresas, tenemos beneficios especiales para tu próximo pedido.`
          : `Hi ${customer.name}, we hope you're enjoying your custom items from *${businessName}*. Remember we offer special perks on your next order when you refer friends or companies!`,
    },
  ];
}

export function getSupplierTemplates(
  supplier: Supplier,
  businessName: string
): WhatsAppTemplate[] {
  const contact = supplier.contact_name || supplier.name;
  return [
    {
      id: 'quote_stock',
      label: { es: 'Cotización y colores', en: 'Quote & colors' },
      build: (lang) =>
        lang === 'es'
          ? `Hola ${contact}, te escribimos de *${businessName}*. ¿Nos puedes confirmar disponibilidad, colores y precio actualizado de termos blancos (20 oz y 30 oz) para reposición de inventario?`
          : `Hello ${contact}, reaching out from *${businessName}*. Could you please confirm current stock availability, colors, and pricing for blank tumblers (20 oz & 30 oz)?`,
    },
    {
      id: 'purchase_order',
      label: { es: 'Nueva orden de compra', en: 'New purchase order' },
      build: (lang) =>
        lang === 'es'
          ? `Buen día ${contact}, desde *${businessName}* deseamos generar una nueva orden de compra. Por favor confírmanos tiempo de despacho (estimado ${supplier.lead_time_days} días) y datos para el pago.`
          : `Good day ${contact}, *${businessName}* would like to place a new purchase order. Please confirm lead time (approx. ${supplier.lead_time_days} days) and payment details.`,
    },
    {
      id: 'payment_sent',
      label: { es: 'Comprobante de pago', en: 'Payment confirmation' },
      build: (lang) =>
        lang === 'es'
          ? `Hola ${contact}, desde *${businessName}* te confirmamos que ya realizamos el pago de nuestra orden de compra. Adjuntamos el soporte por este medio para que por favor programen el despacho.`
          : `Hi ${contact}, from *${businessName}* we confirm payment has been sent for our purchase order. Please find the receipt attached so you can schedule dispatch.`,
    },
    {
      id: 'delivery_tracking',
      label: { es: 'Seguimiento de envío', en: 'Delivery tracking' },
      build: (lang) =>
        lang === 'es'
          ? `Hola ${contact}, te saludamos de *${businessName}*. ¿Nos compartes por favor el número de guía o estado de nuestro último pedido con ustedes? ¡Muchas gracias!`
          : `Hi ${contact}, greetings from *${businessName}*. Could you please share the tracking number or shipping status for our latest order? Thank you!`,
    },
    {
      id: 'delay_claim',
      label: { es: 'Demora en entrega', en: 'Delivery delay' },
      build: (lang) =>
        lang === 'es'
          ? `Hola ${contact}, te escribimos de *${businessName}*. Notamos que el pedido superó el tiempo estimado de ${supplier.lead_time_days} días. ¿Podrías ayudarnos validando la fecha exacta de entrega?`
          : `Hello ${contact}, reaching out from *${businessName}*. Our order has passed the estimated ${supplier.lead_time_days}-day lead time. Could you please confirm the exact delivery date?`,
    },
    {
      id: 'defect_claim',
      label: { es: 'Mercancía defectuosa', en: 'Defective goods' },
      build: (lang) =>
        lang === 'es'
          ? `Hola ${contact}, al revisar el lote recibido en *${businessName}* encontramos algunas unidades con golpes/rayones de fábrica. Te enviamos fotos para gestionar la reposición o nota crédito.`
          : `Hello ${contact}, upon inspecting the received batch at *${businessName}*, we found a few units with factory dents/scratches. Sending photos to arrange replacement or credit note.`,
    },
    {
      id: 'return_warranty',
      label: { es: 'Devolución / Garantía', en: 'Return / Warranty' },
      build: (lang) =>
        lang === 'es'
          ? `Buen día ${contact}, desde *${businessName}* necesitamos coordinar la devolución o garantía de unas unidades del último despacho. Por favor indícanos la dirección y procedimiento de retorno.`
          : `Good day ${contact}, *${businessName}* needs to coordinate a return or warranty claim for items from the last shipment. Please share the return address and instructions.`,
    },
  ];
}

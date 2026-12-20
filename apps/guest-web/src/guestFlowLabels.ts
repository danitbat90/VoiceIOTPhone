import type { Locale } from "@voice-iot-waiter/i18n";

export function guestFlowLabels(locale: Locale) {
  const label = (en: string, he: string, ru: string, ar: string, es: string, fr: string) => ({ en, he, ru, ar, es, fr })[locale];
  return {
    paidBy: label("Paid by", "שולם על ידי", "Плательщик", "دفع بواسطة", "Pagado por", "Payé par"),
    forGuest: label("For", "עבור", "За кого", "عن", "Para", "Pour"),
    viewReceipt: label("View receipt", "הצגת סיכום תשלום", "Посмотреть квитанцию", "عرض الإيصال", "Ver recibo", "Voir le reçu"),
    summaryOnly: label("Payment summary only · Not a tax receipt", "סיכום תשלום בלבד · אינו קבלה לצורכי מס", "Сводка оплаты · Не является кассовым чеком", "ملخص الدفع فقط · ليس إيصالًا ضريبيًا", "Resumen de pago · No es un recibo fiscal", "Récapitulatif de paiement · Sans valeur fiscale"),
    paymentUpdated: label("A payment on your bill was recorded.", "נרשם תשלום בחשבון שלך.", "В вашем счёте зарегистрирована оплата.", "تم تسجيل دفعة في فاتورتك.", "Se registró un pago en tu cuenta.", "Un paiement a été enregistré sur votre addition."),
    recordedPayment: label("Recorded payment", "תשלום שנרשם", "Платёж зарегистрирован", "دفعة مسجلة", "Pago registrado", "Paiement enregistré"),
    reviewCash: label("Review cash payment", "בדיקת תשלום במזומן", "Проверить оплату наличными", "مراجعة الدفع نقداً", "Revisar pago en efectivo", "Vérifier le paiement en espèces"),
    cashUnavailable: label("Cash is unavailable. Check the bill for available methods.", "תשלום במזומן אינו זמין. אפשר לבדוק בחשבון אילו אמצעי תשלום זמינים.", "Оплата наличными недоступна. Проверьте доступные способы в счёте.", "الدفع نقداً غير متاح. راجع طرق الدفع المتاحة في الفاتورة.", "El efectivo no está disponible. Consulta las opciones en la cuenta.", "Le paiement en espèces est indisponible. Consultez les modes sur l'addition."),
    cashCollected: label("Cash collected", "המזומן התקבל", "Наличные получены", "تم استلام النقد", "Efectivo recibido", "Espèces reçues"),
    externalTerminal: label("External card terminal", "מסוף אשראי חיצוני", "Внешний платёжный терминал", "جهاز دفع خارجي", "Terminal externo", "Terminal externe"),
    serviceCharge: label("Service charge", "דמי שירות", "Сервисный сбор", "رسوم الخدمة", "Cargo por servicio", "Frais de service"),
    held: label("Items awaiting approval can’t be paid yet.", "לא ניתן לשלם על מנות שממתינות לאישור.", "Блюда на согласовании пока нельзя оплатить.", "لا يمكن دفع ثمن الأصناف بانتظار الموافقة.", "No se pueden pagar platos pendientes de aprobación.", "Les plats en attente d’approbation ne peuvent pas encore être réglés."),
    quantityCheck: label("Confirm these quantities for manager approval", "אישור הכמויות הבאות לבדיקה של מנהל המשמרת", "Подтвердите количество для согласования с менеджером", "تأكيد الكميات التالية لموافقة المدير", "Confirma las cantidades para la aprobación del gerente", "Confirmez les quantités à soumettre au responsable"),
    unsentTotal: label("Unsent total", "סכום שטרם נשלח", "Итого не отправлено", "مجموع ما لم يُرسل", "Total sin enviar", "Total non envoyé"),
    stale: label("The bill changed. Review the balance before paying.", "החשבון השתנה. יש לבדוק את היתרה לפני התשלום.", "Счёт изменился. Проверьте остаток перед оплатой.", "تغير الحساب. راجع الرصيد قبل الدفع.", "La cuenta cambió. Revisa el saldo antes de pagar.", "L’addition a changé. Vérifiez le solde avant de payer."),
    noMethods: label("No payment method is available. Please ask staff.", "אין אמצעי תשלום זמינים. יש לפנות לצוות.", "Нет доступных способов оплаты. Обратитесь к персоналу.", "لا توجد طرق دفع متاحة. يُرجى طلب المساعدة.", "No hay métodos de pago disponibles. Consulta al personal.", "Aucun mode de paiement disponible. Contactez le personnel."),
    simulate: label("Simulate payment", "הדמיית תשלום", "Имитировать оплату", "محاكاة الدفع", "Simular pago", "Simuler le paiement"),
    decline: label("Simulate decline", "הדמיית סירוב", "Имитировать отказ", "محاكاة الرفض", "Simular rechazo", "Simuler un refus"),
    declined: label("Demo payment declined. Nothing was charged. Retry or go back to change method.", "תשלום ההדגמה נדחה. לא בוצע חיוב. אפשר לנסות שוב או לחזור לבחירת אמצעי אחר.", "Пробный платёж отклонён. Списания нет. Повторите или выберите другой способ.", "رُفض الدفع التجريبي. لم يُخصم شيء. حاول مجددًا أو اختر طريقة أخرى.", "Pago simulado rechazado. Sin cargo. Reintenta o elige otro método.", "Paiement simulé refusé. Aucun débit. Réessayez ou changez de mode."),
    unconfirmed: label("Payment not confirmed. Check the balance before retrying or changing method.", "התשלום לא אושר. יש לבדוק את היתרה לפני ניסיון נוסף או החלפת אמצעי תשלום.", "Оплата не подтверждена. Проверьте остаток перед повторной попыткой или сменой способа.", "لم يتأكد الدفع. تحقق من الرصيد قبل المحاولة أو تغيير الطريقة.", "Pago sin confirmar. Revisa el saldo antes de reintentar o cambiar de método.", "Paiement non confirmé. Vérifiez le solde avant de réessayer ou de changer de mode."),
    submitFailed: label("Order not confirmed. Check your order and try again.", "ההזמנה לא אושרה. יש לבדוק ולנסות שוב.", "Заказ не подтверждён. Проверьте и повторите.", "لم يتأكد الطلب. تحقق وحاول مجدداً.", "Pedido sin confirmar. Revísalo e inténtalo de nuevo.", "Commande non confirmée. Vérifiez et réessayez."),
    nudge: label("Others have confirmed. Send your order whenever you’re ready.", "כבר התקבלו הזמנות בשולחן. אפשר לשלוח כשמתאים.", "За столом уже есть заказы. Отправьте свой, когда будете готовы.", "أكّد آخرون طلباتهم. أرسل طلبك عندما يناسبك.", "Ya hay pedidos confirmados. Envía el tuyo cuando quieras.", "D’autres ont confirmé. Envoyez votre commande à votre rythme."),
    goodbye: label("Thank you for visiting. See you again!", "תודה שבאתם, להתראות!", "Спасибо за визит. До встречи!", "شكرًا لزيارتكم. إلى اللقاء!", "¡Gracias por tu visita! ¡Hasta pronto!", "Merci de votre visite et à bientôt !"),
    remakeRequested: label("Ask for a remake", "לבקש הכנה חוזרת", "Попросить повтор", "طلب إعادة التحضير", "Pedir que lo preparen de nuevo", "Demander une nouvelle préparation"),
    remakeDish: label("Original dish", "המנה המקורית", "Исходное блюдо", "الطبق الأصلي", "Plato original", "Plat d’origine"),
    remakeDishEmpty: label("No submitted dishes to remake yet.", "אין עדיין מנות שנשלחו להכנה חוזרת.", "Пока нет отправленных блюд для повтора.", "لا توجد أطباق مُرسلة لإعادة التحضير بعد.", "Aún no hay platos enviados para repetir.", "Aucun plat envoyé à préparer à nouveau pour l’instant."),
  };
}

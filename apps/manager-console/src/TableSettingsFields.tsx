import type { TableSettings } from "@voice-iot-waiter/firebase-data";
import type { Locale } from "@voice-iot-waiter/i18n";

const words: Record<Locale, string[]> = {
  en: ["Table settings", "Seats", "Shape", "Round", "Square", "Rectangle", "Size", "Small", "Medium", "Large", "Save table settings", "Delete table", "Permanently delete this free table?", "Table settings saved.", "Table deleted."],
  he: ["הגדרות שולחן", "מקומות ישיבה", "צורה", "עגול", "מרובע", "מלבני", "גודל", "קטן", "בינוני", "גדול", "שמירת הגדרות שולחן", "מחיקת שולחן", "למחוק לצמיתות את השולחן הפנוי?", "הגדרות השולחן נשמרו.", "השולחן נמחק."],
  ar: ["إعدادات الطاولة", "المقاعد", "الشكل", "دائري", "مربع", "مستطيل", "الحجم", "صغير", "متوسط", "كبير", "حفظ إعدادات الطاولة", "حذف الطاولة", "حذف هذه الطاولة الفارغة نهائيا؟", "تم حفظ إعدادات الطاولة.", "تم حذف الطاولة."],
  es: ["Ajustes de mesa", "Asientos", "Forma", "Redonda", "Cuadrada", "Rectangular", "Tamaño", "Pequeña", "Mediana", "Grande", "Guardar ajustes", "Eliminar mesa", "¿Eliminar esta mesa libre permanentemente?", "Ajustes guardados.", "Mesa eliminada."],
  fr: ["Paramètres de la table", "Places", "Forme", "Ronde", "Carrée", "Rectangulaire", "Taille", "Petite", "Moyenne", "Grande", "Enregistrer les paramètres", "Supprimer la table", "Supprimer définitivement cette table libre ?", "Paramètres enregistrés.", "Table supprimée."],
  ru: ["Настройки стола", "Места", "Форма", "Круглый", "Квадратный", "Прямоугольный", "Размер", "Маленький", "Средний", "Большой", "Сохранить настройки", "Удалить стол", "Удалить этот свободный стол навсегда?", "Настройки сохранены.", "Стол удалён."],
};

export function customAreaLabels(locale: Locale) {
  const labels: Record<Locale, [string, string, string]> = {
    en: ["Custom area", "Area name", "Assign custom area"],
    he: ["אזור מותאם", "שם האזור", "שיוך לאזור מותאם"],
    ar: ["منطقة مخصصة", "اسم المنطقة", "تعيين منطقة مخصصة"],
    fr: ["Zone personnalisée", "Nom de la zone", "Affecter la zone"],
    es: ["Zona personalizada", "Nombre de la zona", "Asignar zona"],
    ru: ["Своя зона", "Название зоны", "Назначить зону"],
  };
  const [custom, name, assign] = labels[locale];
  return { custom, name, assign };
}

export function tableSettingsLabels(locale: Locale) {
  const [title, seats, shape, round, square, rectangle, size, small, medium, large, save, remove, confirm, saved, removed] = words[locale];
  return { title, seats, shape, round, square, rectangle, size, small, medium, large, save, remove, confirm, saved, removed };
}

export function tableSettingsFromForm(data: FormData): TableSettings {
  return {
    label: String(data.get("label") ?? ""),
    seats: Number(data.get("seats")),
    tableShape: data.get("tableShape") as TableSettings["tableShape"],
    tableSize: data.get("tableSize") as TableSettings["tableSize"],
  };
}

export function TableSettingsFields({ locale, tableLabel, initial }: {
  locale: Locale;
  tableLabel: string;
  initial?: Partial<TableSettings>;
}) {
  const copy = tableSettingsLabels(locale);
  return <>
    <label className="field"><span>{tableLabel}</span><input name="label" required maxLength={24} defaultValue={initial?.label ?? ""} /></label>
    <label className="field"><span>{copy.seats}</span><input name="seats" type="number" required min={1} max={40} step={1} defaultValue={initial?.seats ?? 4} /></label>
    <label className="field"><span>{copy.shape}</span><select name="tableShape" defaultValue={initial?.tableShape ?? "ROUND"}>
      <option value="ROUND">{copy.round}</option><option value="SQUARE">{copy.square}</option><option value="RECTANGLE">{copy.rectangle}</option>
    </select></label>
    <label className="field"><span>{copy.size}</span><select name="tableSize" defaultValue={initial?.tableSize ?? "MEDIUM"}>
      <option value="SMALL">{copy.small}</option><option value="MEDIUM">{copy.medium}</option><option value="LARGE">{copy.large}</option>
    </select></label>
  </>;
}

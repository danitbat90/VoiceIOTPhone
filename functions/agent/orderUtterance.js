const counts = new Map([
  "one אחד אחת один одну un une uno una",
  "two שני שתי שניים שתיים два две deux dos",
  "three שלוש שלושה три trois tres",
  "four ארבע ארבעה четыре quatre cuatro",
  "five חמש חמישה пять cinq cinco",
  "six שש שישה шесть seis",
  "seven שבע שבעה семь sept siete",
  "eight שמונה восемь huit ocho",
  "nine תשע תשעה девять neuf nueve",
  "ten עשר עשרה десять dix diez",
].flatMap((words, index) => words.split(" ").map((word) => [word, index + 1])));

/** Only a count adjacent to the dish, never a number buried in its name. */
export function splitDishCount(target) {
  const tokens = target.trim().split(/\s+/u);
  if (tokens.length > 1) {
    for (const index of [0, tokens.length - 1]) {
      const word = tokens[index].toLowerCase();
      const quantity = /^\d+$/.test(word) ? Number(word) : counts.get(word);
      if (quantity == null) continue;
      tokens.splice(index, 1);
      return { target: tokens.join(" "), quantity };
    }
  }
  return { target, quantity: null };
}

export function uncertainOrder(text) {
  return /[?؟]|\b(?:don['’]?t|wouldn['’]?t|not|never|no|maybe|perhaps|if|or|instead|without|unless|wait|cancel|stop|except|pourquoi|pas|quizás)\b|(?:^|\s)(?:לא|בלי|אולי|או|אל|не|нет|или|لا|أو)(?=$|[\s,.!])/iu.test(text);
}

function cleanedAddTarget(target) {
  const value = String(target ?? "").trim();
  if (!value || /^(?:a|the|some|something|anything|whatever|please|more|another|one|two|three|\d+|un|une|el|la|los|las|le|les|al|algo|quelque chose)$/iu.test(value)
    || /\b(?:and|then|send|submit|remove|what|how|why|which|when|y|luego|et|puis)\b/iu.test(value)
    || /(?:^|\s)(?:و|ثم)(?:\s|$)/u.test(value)) return null;
  return splitDishCount(value);
}

export function englishAddCommand(text) {
  return guestAddCommand(text);
}

/** Explicit add phrasing in the six guest languages; returns the named dish target. */
export function guestAddCommand(text) {
  const raw = String(text ?? "").trim();
  if (!raw || uncertainOrder(raw)) return null;
  const value = raw.toLocaleLowerCase();
  const english = value.match(/^(?:(?:yes|ok|okay|please)[, ]+)?add\s+(.+?)\s*[.!]*$/u);
  if (english) {
    const target = english[1].replace(/^(?:the|a|an)\s+/u, "").replace(/(?:\s+to (?:my|the) (?:order|cart))?(?:,? please)?$/u, "");
    return cleanedAddTarget(target);
  }
  const hebrew = raw.match(/^(?:(?:כן|בבקשה)[, ]+)?(?:תוסיף|תוסיפי|תוסיפו|להוסיף|אקח|ניקח|תביא|תביאי)\s+(?:את\s+)?(.+?)\s*[.!?]*$/u);
  if (hebrew) return cleanedAddTarget(hebrew[1]);
  const russian = raw.match(/^(?:(?:да|пожалуйста)[, ]+)?(?:добавь|добавьте|добавить|закажи|закажите)\s+(.+?)\s*[.!?]*$/iu);
  if (russian) return cleanedAddTarget(russian[1]);
  const spanish = value.match(/^(?:(?:sí|si|por favor)[, ]+)?(?:añade|añadir|agrega|agregar|pon|poner)\s+(?:el |la |los |las |un |una )?(.+?)\s*[.!]*$/u);
  if (spanish) return cleanedAddTarget(spanish[1].replace(/(?:\s+a (?:mi|el) (?:pedido|carrito))?(?:,? por favor)?$/u, ""));
  const french = value.match(/^(?:(?:oui|s'il vous plaît|s'il te plaît)[, ]+)?(?:ajoute|ajoutez|ajouter)\s+(?:le |la |les |un |une |l['’])?(.+?)\s*[.!]*$/u);
  if (french) return cleanedAddTarget(french[1].replace(/(?:\s+(?:à|a) (?:ma|la) commande)?(?:,? s'il vous plaît)?$/u, ""));
  const arabic = raw.match(/^(?:(?:نعم|من فضلك)[, ]+)?(?:أضف|أضيفي|أضيفوا|ضيف)\s+(.+?)\s*[.!?؟]*$/u);
  if (arabic) return cleanedAddTarget(arabic[1]);
  return null;
}

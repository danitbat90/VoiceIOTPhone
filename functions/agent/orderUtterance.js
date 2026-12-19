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

export function englishAddCommand(text) {
  const match = text.trim().toLowerCase().match(/^(?:(?:yes|ok|okay|please)[, ]+)?add\s+(.+?)\s*[.!]*$/u);
  if (!match || uncertainOrder(text)) return null;
  const target = match[1].replace(/^(?:the|a|an)\s+/u, "").replace(/(?:\s+to (?:my|the) (?:order|cart))?(?:,? please)?$/u, "");
  if (!target || /^(?:a|the|some|something|anything|whatever|please|more|another|one|two|three|\d+)$/u.test(target)
    || /\b(?:and|then|send|submit|remove|what|how|why|which|when)\b/u.test(target)) return null;
  return splitDishCount(target);
}

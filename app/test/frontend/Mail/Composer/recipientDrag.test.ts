import { describe, expect, test } from "vitest";
import { ArrayColl } from "svelte-collections";
import { dropIndexAt, moveRecipient } from "../../../../frontend/Contacts/PersonAutocomplete/recipientDrag";

function person(emailAddress: string): any {
  return { emailAddress, name: emailAddress.split("@")[0] };
}
function emails(coll: ArrayColl<any>): string[] {
  return coll.contents.map(p => p.emailAddress);
}

describe("moveRecipient: перенос адресата между полями", () => {
  test("из «Кому» в «Копию» в указанное место", () => {
    let a = person("a@x.ru"), b = person("b@x.ru");
    let to = new ArrayColl([a, b]);
    let cc = new ArrayColl([person("c@x.ru"), person("d@x.ru")]);
    expect(moveRecipient(a, to, cc, 1)).toBe(true);
    expect(emails(to)).toEqual(["b@x.ru"]);
    expect(emails(cc)).toEqual(["c@x.ru", "a@x.ru", "d@x.ru"]);
  });

  test("без позиции — в конец", () => {
    let a = person("a@x.ru");
    let to = new ArrayColl([a]);
    let bcc = new ArrayColl([person("z@x.ru")]);
    moveRecipient(a, to, bcc);
    expect(emails(to)).toEqual([]);
    expect(emails(bcc)).toEqual(["z@x.ru", "a@x.ru"]);
  });

  test("с Alt копируется: остаётся и в исходном поле", () => {
    let a = person("a@x.ru");
    let to = new ArrayColl([a]);
    let cc = new ArrayColl<any>([]);
    expect(moveRecipient(a, to, cc, 0, true)).toBe(true);
    expect(emails(to)).toEqual(["a@x.ru"]);
    expect(emails(cc)).toEqual(["a@x.ru"]);
  });

  test("адрес уже есть в целевом поле — не дублируется", () => {
    let a = person("A@X.ru");
    let to = new ArrayColl([a]);
    let cc = new ArrayColl([person("a@x.ru ")]);
    expect(moveRecipient(a, to, cc, 0, true)).toBe(false);
    expect(emails(to)).toEqual(["A@X.ru"]);
    expect(moveRecipient(a, to, cc, 0)).toBe(true);
    expect(emails(to)).toEqual([]);
    expect(cc.length).toBe(1);
  });

  test("порядок внутри поля", () => {
    let [a, b, c] = [person("a@x.ru"), person("b@x.ru"), person("c@x.ru")];
    let to = new ArrayColl([a, b, c]);
    expect(moveRecipient(a, to, to, 3)).toBe(true);
    expect(emails(to)).toEqual(["b@x.ru", "c@x.ru", "a@x.ru"]);
    expect(moveRecipient(a, to, to, 0)).toBe(true);
    expect(emails(to)).toEqual(["a@x.ru", "b@x.ru", "c@x.ru"]);
    expect(moveRecipient(c, to, to, 1)).toBe(true);
    expect(emails(to)).toEqual(["a@x.ru", "c@x.ru", "b@x.ru"]);
  });

  test("бросок на своё же место ничего не меняет", () => {
    let [a, b] = [person("a@x.ru"), person("b@x.ru")];
    let to = new ArrayColl([a, b]);
    expect(moveRecipient(a, to, to, 0)).toBe(false);
    expect(moveRecipient(a, to, to, 1)).toBe(false);
    expect(moveRecipient(a, to, to, 1, true)).toBe(false);
    expect(emails(to)).toEqual(["a@x.ru", "b@x.ru"]);
  });

  test("адресата уже нет в исходном поле — ничего не делаем", () => {
    let to = new ArrayColl<any>([]);
    let cc = new ArrayColl<any>([]);
    expect(moveRecipient(person("a@x.ru"), to, cc)).toBe(false);
    expect(cc.length).toBe(0);
  });

  test("позиция за пределами списка ограничивается", () => {
    let a = person("a@x.ru");
    let to = new ArrayColl([a]);
    let cc = new ArrayColl([person("b@x.ru")]);
    moveRecipient(a, to, cc, 99);
    expect(emails(cc)).toEqual(["b@x.ru", "a@x.ru"]);
  });
});

describe("dropIndexAt: место вставки по положению мыши", () => {
  // Две строки пилюль: [0][1] сверху, [2] снизу
  let rects = [
    { left: 0, right: 100, top: 0, bottom: 24 },
    { left: 110, right: 200, top: 0, bottom: 24 },
    { left: 0, right: 80, top: 30, bottom: 54 },
  ];
  test("левая половина пилюли — перед ней, правая — после", () => {
    expect(dropIndexAt(rects, 10, 10)).toBe(0);
    expect(dropIndexAt(rects, 90, 10)).toBe(1);
    expect(dropIndexAt(rects, 190, 10)).toBe(2);
  });
  test("вторая строка и пустое место после всех", () => {
    expect(dropIndexAt(rects, 300, 10)).toBe(2);
    expect(dropIndexAt(rects, 10, 40)).toBe(2);
    expect(dropIndexAt(rects, 300, 40)).toBe(3);
  });
  test("пустое поле — в начало", () => {
    expect(dropIndexAt([], 50, 50)).toBe(0);
  });
});

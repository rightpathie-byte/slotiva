// Made-up clients of the demo schedule: Ukrainian first names + surnames that fit any gender.

const WOMEN = ["Олена", "Ірина", "Наталія", "Тетяна", "Юлія", "Анна", "Марія", "Світлана", "Катерина", "Людмила", "Дарина", "Софія", "Вікторія", "Анастасія", "Христина", "Оксана", "Галина", "Яна", "Аліса", "Соломія"];
const MEN = ["Андрій", "Олександр", "Сергій", "Дмитро", "Богдан", "Тарас", "Максим", "Юрій", "Роман", "Віталій", "Павло", "Назар", "Микола", "Артур", "Євген", "Степан", "Ілля", "Остап", "Василь", "Ігор"];
const SURNAMES = ["Шевчук", "Бойко", "Ткаченко", "Кравчук", "Олійник", "Поліщук", "Савченко", "Марченко", "Руденко", "Мороз", "Лисенко", "Петренко", "Клименко", "Павленко", "Кузьменко", "Гончарук", "Романюк", "Левченко", "Ярошенко", "Гаврилюк", "Мельничук", "Данилюк", "Білик"];

/** Clients of each gender; regulars come back, so cards have a history. */
export const POOL = 60;

/** Client number `n` (0 … POOL − 1): always the same name. */
export function clientName(woman: boolean, n: number): string {
  const first = woman ? WOMEN : MEN;
  return `${first[n % first.length]} ${SURNAMES[(n * 7 + (woman ? 0 : 11)) % SURNAMES.length]}`;
}

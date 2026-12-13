export interface TimelineEvent {
  /** Stable id of the 3D particle figure (used by the WebGL layer from step 3). */
  figure: string;
  title: string;
  author: string;
  /** Long date shown on the card. */
  dateLabel: string;
  /** Short label next to the dot on the vertical line. */
  yearShort: string;
  place: string;
  description: string;
  /** Chronological accent colour, warm in antiquity -> cool in the present. */
  accent: string;
}

export const EVENTS: TimelineEvent[] = [
  {
    figure: "wheel",
    title: "Колесо",
    author: "Месопотамия · автор неизвестен",
    dateLabel: "~3500 до н. э.",
    yearShort: "3500 до н. э.",
    place: "Месопотамия",
    description:
      "Диск, который катится, а не волочится. Колесо повозок, гончарного круга и прялки впервые отделило движение от трения земли.",
    accent: "#e0a35c",
  },
  {
    figure: "book",
    title: "Печатная книга",
    author: "Йоханнес Гутенберг",
    dateLabel: "~1440",
    yearShort: "1440",
    place: "Майнц, Германия",
    description:
      "Подвижные металлические литеры и печатный станок сделали текст массовым: книга перестала быть рукописной редкостью.",
    accent: "#cd7f52",
  },
  {
    figure: "telescope",
    title: "Телескоп",
    author: "Галилео Галилей",
    dateLabel: "1609",
    yearShort: "1609",
    place: "Падуя, Италия",
    description:
      "Труба с линзами, повёрнутая в небо, показала спутники Юпитера и фазы Венеры — вселенная оказалась больше и сложнее неба над головой.",
    accent: "#e3b84f",
  },
  {
    figure: "locomotive",
    title: "Паровоз",
    author: "Джордж Стефенсон",
    dateLabel: "1814",
    yearShort: "1814",
    place: "Англия",
    description:
      "Паровая тяга на рельсах связала города и шахты в одну сеть. Время впервые стало железнодорожным — по расписанию, а не по солнцу.",
    accent: "#b08a68",
  },
  {
    figure: "bulb",
    title: "Лампа накаливания",
    author: "Томас Эдисон",
    dateLabel: "1879",
    yearShort: "1879",
    place: "Менло-Парк, США",
    description:
      "Угольная нить в вакууме светилась часами. Вместе с лампой пришла электрическая сеть, а с ней — ночь, которую можно было отменить.",
    accent: "#f2c14e",
  },
  {
    figure: "airplane",
    title: "Самолёт",
    author: "Братья Уилбур и Орвилл Райт",
    dateLabel: "1903",
    yearShort: "1903",
    place: "Китти-Хок, США",
    description:
      "Двенадцать секунд полёта над песчаными дюнами. Крыло, ветер и двигатель впервые удержали человека в воздухе под контролем.",
    accent: "#6ec6e8",
  },
  {
    figure: "dna",
    title: "Двойная спираль ДНК",
    author: "Джеймс Уотсон, Фрэнсис Крик, Розалинда Франклин",
    dateLabel: "1953",
    yearShort: "1953",
    place: "Кембридж, Англия",
    description:
      "Структура молекулы наследственности показала, как информация о живом записывается, копируется и передаётся из поколения в поколение.",
    accent: "#5ed9a7",
  },
  {
    figure: "rocket",
    title: "Первый человек в космосе",
    author: "Сергей Королёв · Юрий Гагарин",
    dateLabel: "12 апреля 1961",
    yearShort: "1961",
    place: "Байконур, СССР",
    description:
      "Ракета «Восток» вывела Юрия Гагарина на орбиту Земли — 108 минут, изменившие представление о том, где заканчивается дом человека.",
    accent: "#f07856",
  },
  {
    figure: "web",
    title: "Всемирная паутина",
    author: "Тим Бернерс-Ли",
    dateLabel: "1989",
    yearShort: "1989",
    place: "ЦЕРН, Женева",
    description:
      "Гиперссылки, адреса страниц и браузер. Изобретённая в физическом институте паутина связала документы всего мира в одну сеть.",
    accent: "#57b8e8",
  },
  {
    figure: "smartphone",
    title: "Смартфон",
    author: "Apple · Стив Джобс",
    dateLabel: "2007",
    yearShort: "2007",
    place: "Купертино, США",
    description:
      "Телефон, интернет, камера и компьютер в одном монолите стекла. iPhone сделал вычислительную мощность предметом, который носят в кармане.",
    accent: "#a78bfa",
  },
];

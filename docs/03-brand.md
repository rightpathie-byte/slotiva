# 03 — Бренд і назва

## 1. Дві рівні бренду

| Рівень | Що це | Де видно |
|---|---|---|
| **Продукт** (назва бота) | Шаблон автора, який продається замовникам | Ім'я бота, аватар, онбординг, «Працює на …» дрібно внизу Mini App, опис у портфоліо |
| **Салон** (демо-дані) | Вигаданий бізнес у пісочниці, змінюється пресетом | Шапка Mini App, тексти повідомлень, адреса, послуги |

У реальному розгортанні салон = бізнес замовника, а назва продукту лишається лише в «Працює на …» (вимикається в конфігу).

## 2. Назва продукту

Юзернейми перевірено 14.12.2026 через t.me: «вільний» = за адресою немає бота. Остаточно підтверджує лише BotFather при створенні.

| # | Назва | Юзернейм | Статус | Сенс | Плюси / мінуси |
|---|---|---|---|---|---|
| 1 | **Slotiva** | `@slotiva_bot` (запасний `@slotiva_demo_bot`) | вільний | slot + жіноче закінчення, звучить як бренд б'юті-сервісу | + працює і для Freelancehunt, і для Upwork; легко вимовити; домен-стиль. − не українське слово |
| 2 | **Вільне вікно** | `@vilnevikno_bot` | вільний | «вікно» — сленг майстрів для вільного часу | + теплий і зрозумілий в Україні. − на англомовних біржах не читається, довгий |
| 3 | **Vizyta** | `@vizyta_bot` | вільний | «візит» | + коротко, зрозуміло обома мовами. − менш яскраво |
| 4 | **Запишись** | `@zapyshys_bot` | вільний | заклик до дії | + одразу ясно, що робить бот. − звучить як кнопка, а не бренд; не для англомовних |
| 5 | **Хвилинка** | `@hvylynka_zapys_bot` | основний `@hvylynka_bot` зайнятий; цей не перевірено | запис за хвилину | + обіцянка швидкості. − довгий юзернейм |

Зайняті й відкинуті: Slotta, Vikontse, ЧасЄ, Tapbook, Zapysnyk, NaZapys (вже є бот для майстрів), Bookimo, Bookla, Часик, Vizytka.

**Обрано: Slotiva (`@slotiva_bot`).** Портфоліо піде на кілька бірж, включно з англомовними; назва має бути однаково зрозумілою всюди й не звучати як «студентський бот».

### Тексти для BotFather (для Slotiva)

| Поле | UA | EN |
|---|---|---|
| Name | Slotiva — онлайн-запис | Slotiva — online booking |
| About (≤120) | Запис до майстра за 30 секунд: вільний час, оплата, нагадування. Демо: спробуйте як клієнт і як адмін. | Book a pro in 30 seconds: free slots, payment, reminders. Demo: try it as a client and as an admin. |
| Description (≤512, екран перед /start) | Slotiva — бот онлайн-запису для салонів, барбершопів, СТО та клінік.<br>• обирайте послугу, майстра й час у зручному календарі<br>• оплачуйте передоплату онлайн<br>• отримуйте нагадування й переносьте запис в один тап<br>Це демо: натисніть «Старт», запишіться як клієнт, а потім відкрийте адмінку свого салону. | Slotiva is an online booking bot for salons, barbershops, car services and clinics.<br>• pick a service, a pro and a time in a clear calendar<br>• pay a deposit online<br>• get reminders and reschedule in one tap<br>This is a demo: press Start, book as a client, then open your own salon's admin panel. |

Мовні версії About/Description задаються через `setMyShortDescription` / `setMyDescription` з `language_code`.

## 3. Демо-салони за пресетами

Адреси — реальні вулиці Києва, щоб кнопка «Маршрут» відкривала карту. Телефон салону в демо не показується (кнопка «Подзвонити» схована в `MODE=demo`).

| Пресет | Назва | Коротко (для повідомлень) | Підпис | Адреса |
|---|---|---|---|---|
| Салон краси (типовий) | **Lumi Beauty Studio** | Lumi | Манікюр, брови, волосся | вул. Саксаганського, 41, Київ |
| Барбершоп | **Brytva Barbershop** | Brytva | Стрижки й борода | вул. Ярославів Вал, 22, Київ |
| СТО | **Garage 47** | Garage 47 | Сервіс і діагностика авто | вул. Кирилівська, 104, Київ |
| Косметолог / клініка | **Derma Lab** | Derma Lab | Косметологія і догляд | вул. Антоновича, 68, Київ |

## 4. Тон повідомлень

**Характер:** дружній адміністратор доброго салону — тепло, коротко, по суті. Не кумедний, не канцелярський.

| Правило | Так | Не так |
|---|---|---|
| Звертання на «ви», з малої літери | «Чекаємо вас у п'ятницю» | «Шановний клієнте!», «Ви» |
| Одна думка — одне речення, ≤ 3 рядки до кнопок | «Записали вас на пт, 19 груд о 14:30.» | Абзаци з поясненнями |
| Кнопка = дієслово + результат | «Записатися на 14:30», «Перенести запис» | «ОК», «Далі», «Підтвердити операцію» |
| Помилка: що сталося + що робити | «Не вдалося з'єднатися. Перевірте інтернет і спробуйте ще раз.» | «Error 500», «Щось пішло не так» без дії |
| Без провини клієнта | «Цей час щойно зайняли» | «Ви не встигли» |
| Емодзі: максимум 1 на повідомлення, лише функціональні (📅 ⏰ ✅ 💳 ⭐ 📍) | «⏰ Нагадуємо: завтра о 14:30» | 🎉🔥💅✨ |
| Формат дати/часу | «пт, 19 груд · 14:30», «завтра о 14:30» | «19.12.2026 14:30:00» |
| Гроші | «450 грн», «передоплата 200 грн» | «450.00 UAH», «450₴» |
| Тривалість | «1 год 30 хв» | «90 min» |
| Англійська — природна, не дослівний переклад | «See you Friday!» | «We are waiting for you on Friday» |

Заборонені слова: «помилка сервера», «невалідний», «операція», «користувач», «шановний», «lorem», «test».

### Приклади

| Ситуація | UA | EN |
|---|---|---|
| `/start`, перший раз | Привіт! Я бот запису **Lumi Beauty Studio**. Оберіть послугу та вільний час — це займе пів хвилини. | Hi! I'm the booking bot for **Lumi Beauty Studio**. Pick a service and a free time — it takes half a minute. |
| Онбординг 1/3 | **Запис за 30 секунд.** Послуга, майстер, вільний час — і готово. | **Book in 30 seconds.** Service, pro, free time — done. |
| Онбординг 2/3 | **Нагадаємо і збережемо час.** Нагадування за добу й за 2 години, перенесення в один тап. | **We'll remind you.** Reminders a day and 2 hours before, reschedule in one tap. |
| Онбординг 3/3 | **Спробуйте і як власник.** У меню є адмінка вашого демо-салону: розклад, послуги, статистика. | **Try it as the owner too.** The menu has your demo salon's admin: schedule, services, stats. |
| Запис створено | ✅ Записали вас!<br>Манікюр з покриттям · Оксана<br>пт, 19 груд · 14:30–16:00<br>📍 вул. Саксаганського, 41 | ✅ You're booked!<br>Gel manicure · Oksana<br>Fri, Dec 19 · 2:30–4:00 PM<br>📍 41 Saksahanskoho St |
| Нагадування за 24 год | ⏰ Завтра о 14:30 — манікюр з покриттям в Lumi. Усе в силі? | ⏰ Tomorrow at 2:30 PM — gel manicure at Lumi. Still on? |
| Нагадування за 2 год | Через 2 години чекаємо вас у Lumi. 📍 Маршрут — кнопкою нижче. | See you at Lumi in 2 hours. 📍 Directions below. |
| Клієнт підтвердив | Дякуємо, чекаємо! | Thanks, see you soon! |
| Слот зайняли | Цей час щойно зайняли. Ось найближчі вільні: | Someone just took this time. Here are the nearest free slots: |
| Немає мережі | Не вдалося з'єднатися. Перевірте інтернет і спробуйте ще раз. | Couldn't connect. Check your internet and try again. |
| Оплата не пройшла | Оплата не пройшла — гроші не списано. Спробуйте ще раз або іншу картку. | The payment didn't go through — you weren't charged. Try again or use another card. |
| Час на оплату минув | Ми не дочекалися оплати, тож звільнили час. Запишіться знову — це швидко. | We didn't receive the payment, so the slot was released. Book again — it's quick. |
| Скасування вчасно | Скасували запис. Передоплату 200 грн повернемо на картку протягом кількох хвилин. | Booking cancelled. Your 200 UAH deposit will be refunded to your card within minutes. |
| Скасування після дедлайну (попередження) | До візиту менше 3 годин, тому передоплата не повертається. Скасувати запис? | Your visit is less than 3 hours away, so the deposit is non-refundable. Cancel anyway? |
| Ліміт записів | У вас уже 3 майбутні записи. Щоб додати новий, скасуйте або дочекайтеся одного з них. | You already have 3 upcoming bookings. Cancel one or wait until one has passed to add another. |
| Клієнт заблокований | На жаль, онлайн-запис для вас недоступний. Зв'яжіться із салоном, і ми все вирішимо. | Online booking isn't available for you. Please contact the salon and we'll sort it out. |
| Потрібна передоплата (поріг) | Для вашого запису потрібна передоплата. Вона зараховується у вартість послуги. | A deposit is required for your booking. It counts toward the service price. |
| Запит відгуку | Як вам візит до Оксани? Оцініть від 1 до 5 — це допоможе нам ставати кращими. | How was your visit with Oksana? Rate it from 1 to 5 — it helps us improve. |
| Дякуємо за відгук | Дякуємо! Записати вас знову до Оксани? | Thank you! Book Oksana again? |
| Майстер захворів (клієнту) | На жаль, Оксана захворіла і не зможе прийняти вас пт, 19 груд о 14:30. Передоплату повернемо. Оберіть інший час або іншого майстра: | Unfortunately, Oksana is ill and can't see you on Fri, Dec 19 at 2:30 PM. Your deposit will be refunded. Choose another time or pro: |
| Плашка демо (сповіщення адміну) | Демо: так ваш адміністратор отримає новий запис. | Demo: this is how your admin receives a new booking. |
| Плашка демо (оплата) | Демо: гроші не списуються. Використайте тестову картку нижче. | Demo: no real money is charged. Use the test card below. |
| Контакт розробника | Хочете такого бота для свого бізнесу? Налаштую під вас за кілька днів. | Want a bot like this for your business? I'll set it up for you in a few days. |

Повні тексти всіх екранів і повідомлень — у `04-flows.md`.

## 5. Аватар бота

**Ідея:** кругла плитка з м'яким градієнтом; у центрі — спрощений тег-слот (заокруглений прямокутник календарного слоту) з галочкою, що переходить у літеру «S». Читається на 40 px, без тексту.

**Технічно:** 1024×1024 PNG, важливе — у центральному колі 80% (Telegram обрізає по колу), без дрібних деталей, контраст і на світлій, і на темній темі.

**Обрано: варіант B — «Корал»** (один аватар для всіх тем салону).

**Промпт (EN — генератори краще розуміють англійську):**

```
App icon for a booking service called Slotiva. A single bold rounded-square
calendar time-slot shape in the center, with a smooth checkmark that flows
into a stylized letter "S". Flat vector style with a subtle soft gradient and
one gentle inner highlight, no outlines, no text, no small details.
Background: a smooth diagonal gradient from {COLOR_A} to {COLOR_B}.
The symbol is white. Centered composition with generous padding so it stays
fully visible when cropped to a circle. Clean, modern, premium,
looks like a top App Store icon. 1024x1024, square.
```

| Варіант | {COLOR_A} → {COLOR_B} | Настрій |
|---|---|---|
| A — «Слива» | deep plum #5B3DF5 → soft violet #9B7BFF | сучасний SaaS, виділяється серед синіх ботів |
| B — «Корал» | warm coral #FF6B5B → peach #FFA37A | б'юті, тепло, дружньо |

## 6. Фото майстрів (Nano Banana)

### Правила серії
- Усі 16 фото — один стиль: портрет по плечі, квадрат 1:1, м'яке денне світло зліва, теплі нейтральні тони, фон — розмите робоче місце.
- Люди вигадані, різного віку й типажу, природний вигляд, без «глянцю».
- Промпт = **базовий блок** + **рядок людини** + **блок заборон**.

**Базовий блок**
```
Professional headshot portrait photo, head and shoulders, square 1:1.
Shot on a full-frame camera with an 85mm lens at f/2.0, soft natural window
light from the left, warm neutral color grading, shallow depth of field.
The person looks at the camera with a calm, friendly, natural smile.
Realistic skin texture with visible pores and slight natural imperfections,
no beauty retouching. Background: {WORKPLACE}, softly blurred.
Part of a consistent staff photo series for a small business website.
```

**Блок заборон**
```
No text, no logos, no watermark, no heavy makeup, no plastic or airbrushed
skin, no exaggerated features, no extra fingers, hands not visible,
no jewelry except small studs, no sunglasses.
```

### Рядки людей

**Lumi Beauty Studio** — {WORKPLACE}: `a bright modern nail and beauty studio with light wood and white walls`

| Майстер | Рядок людини |
|---|---|
| Оксана Коваль — майстер манікюру | `A 29-year-old Ukrainian woman with long dark brown hair in a low ponytail, warm brown eyes, wearing a beige work tunic.` |
| Вікторія Мельник — бровист і лешмейкер | `A 26-year-old Ukrainian woman with straight shoulder-length light blonde hair, light makeup, wearing a black work tunic.` |
| Аліна Шевченко — перукар-колорист | `A 34-year-old Ukrainian woman with a wavy copper-red bob, a few freckles, wearing a black hairdresser apron over a white t-shirt.` |
| Марина Бондар — майстер педикюру | `A 41-year-old Ukrainian woman with a short ash-brown pixie cut, small laugh lines, wearing a light grey work tunic.` |

**Brytva Barbershop** — {WORKPLACE}: `a dark-toned barbershop with brick walls, leather chairs and warm lamps`

| Майстер | Рядок людини |
|---|---|
| Артем — барбер | `A 31-year-old Ukrainian man with a full well-groomed dark beard and an undercut, wearing a black barber apron with leather straps.` |
| Денис — барбер | `A 27-year-old Ukrainian man with a short skin fade, light stubble, wearing a denim shirt.` |
| Максим — топ-барбер | `A 38-year-old Ukrainian man with a shaved head and a neat beard with some grey, wearing a plain black t-shirt.` |
| Ігор — майстер класичних стрижок | `A 45-year-old Ukrainian man with salt-and-pepper side-parted hair and a trimmed moustache, wearing a white shirt and a dark barber vest.` |

**Garage 47** — {WORKPLACE}: `a clean modern car service workshop with a lifted car and tool walls`

| Майстер | Рядок людини |
|---|---|
| Василь — моторист | `A 48-year-old Ukrainian man with short grey hair and a weathered friendly face, wearing navy blue mechanic overalls.` |
| Олег — діагност | `A 35-year-old Ukrainian man with short dark hair and a clean shave, wearing a dark grey work polo shirt.` |
| Сергій — шиномонтаж | `A 29-year-old Ukrainian man with short light-brown hair and light stubble, wearing a black work jacket.` |
| Андрій — автоелектрик | `A 40-year-old Ukrainian man with thin rectangular glasses and short brown hair, wearing navy blue mechanic overalls.` |

**Derma Lab** — {WORKPLACE}: `a calm minimalist cosmetology clinic with white and sage-green interior`

| Майстер | Рядок людини |
|---|---|
| Ірина — лікар-косметолог | `A 38-year-old Ukrainian woman with dark hair in a neat bun, wearing a white medical coat.` |
| Наталія — дерматолог | `A 46-year-old Ukrainian woman with chin-length chestnut hair and thin glasses, wearing a white medical coat.` |
| Юлія — масажист | `A 30-year-old Ukrainian woman with a light brown ponytail, wearing sage-green medical scrubs.` |
| Катерина — косметист | `A 27-year-old Ukrainian woman with long wavy dark blonde hair tucked behind her ears, wearing a white work tunic.` |

### Обкладинки салонів (шапка Mini App)

Базовий блок для всіх: `Wide interior photo, 16:9, no people, soft natural daylight, warm neutral grading, realistic, magazine-quality, no text, no logos.`

| Салон | Опис сцени |
|---|---|
| Lumi | `A bright modern nail and beauty studio: two manicure tables with soft lamps, light wood, white walls, a few green plants.` |
| Brytva | `A cozy barbershop: three leather barber chairs, brick wall, warm Edison lamps, mirrors.` |
| Garage 47 | `A clean modern car service bay: one car on a lift, organized tool walls, epoxy floor, bright LED light.` |
| Derma Lab | `A minimalist cosmetology treatment room: a white treatment chair, sage-green accent wall, soft diffused light.` |

### Чек-ліст перед тим, як брати фото
- [ ] Очі: однакові зіниці, природні відблиски, погляд у камеру.
- [ ] Зуби: природна кількість, без «суцільної смуги».
- [ ] Вуха, сережки: симетрично, без злиття з волоссям.
- [ ] Шкіра: видно пори, без воскового блиску.
- [ ] Волосся: окремі пасма на краях, без «розмиття в фон».
- [ ] Одяг: шви, ґудзики й лямки логічні.
- [ ] Фон: без спотворених предметів і псевдотексту.
- [ ] Серія: світло, тон і кадрування однакові з рештою фото.

Формат для проєкту: обрізати до 512×512 (аватари) і 1280×720 (обкладинки), WebP, класти в `webapp/public/demo/<пресет>/`.

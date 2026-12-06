# Архитектура (Architecture)

## Системен преглед

"The Best Idea Eatery" е Single Page Application (SPA), което използва React на фронтенда и Firebase като Backend-as-a-Service (BaaS) за съхранение на данни и автентикация.
Приложението е мултиезично и е фокусирано върху управлението на кулинарни рецепти, наличности от продукти (килер) и общност за любители на кулинарията.

## Технологии

*   **Фронтенд:** React 19
*   **Сбор (Build tool):** Vite
*   **Маршрутизация:** React Router DOM
*   **Стилизация:** Tailwind CSS
*   **Иконки:** Lucide React
*   **Интернационализация (i18n):** i18next, react-i18next
*   **Бекенд/База данни:** Firebase (Authentication, Firestore, Storage)

## Структура на проекта

```
src/
├── assets/          # Статични ресурси (изображения, шрифтове)
├── components/      # Преизползваеми UI компоненти
│   ├── Header.jsx   # Класически мобилен хедър
│   ├── Navigation.jsx # Класическа мобилна долна лента
│   ├── DesktopHeader.jsx # Класически десктоп хедър
│   ├── DesktopFooter.jsx # Споделен десктоп футър
│   └── shells/      # Многошаблонна shell архитектура (AppShell, Editorial*, FreshMarket*)
├── context/         # React Context доставчици (AuthContext, AppContext, ThemeContext)
├── data/            # Статични данни и таксономии (cuisines, recipe_categories, wines, achievements)
├── lib/             # Споделени библиотеки и конфигурации
│   ├── firebase.js  # Конфигурация за връзка с Firebase
│   ├── imageUtils.js # Помощни функции за преоразмеряване на снимки
│   ├── moderationUtils.js # Интеграция с Google Cloud Vision API за модерация
│   ├── localeUtils.js # Многоезична помощ за локализация (BG, EN, ES, IT, FR, DE)
│   ├── activityLogger.js # Логика за записване на системни действия
│   ├── wineMatcher.js   # Интелигентен сомелиерски алгоритъм за винено съчетаване
│   ├── shoppingListUtils.js # Нормализация, групи магазини, преместване и история за /shopping-list
│   └── recipeMatcherEngine.js # Двигател за съпоставяне на съставки и килер (3 нива, Staples, ротация)
├── models/          # Дефиниции на модели/интерфейси (ако се използва TypeScript или JSDoc)
├── pages/           # Компоненти, представляващи отделните страници (42 страници)
│   ├── Home.jsx             # Начална страница (шаблон-адаптивни Hero и карти)
│   ├── Pantry.jsx           # Управление на килера
│   ├── ShoppingList.jsx     # Самостоятелен списък за пазаруване, Focus Mode и История
│   ├── AIAssistant.jsx      # AI асистент
│   ├── RecipeDetail.jsx     # Детайли за рецепта
│   ├── AdminDashboard.jsx   # Контролен панел за администрация
│   ├── admin/
│   │   ├── ManageAppearance.jsx # Глобален CMS избор на шаблон (/admin/appearance)
│   │   └── ...              # Останалите 14 административни страници
│   └── ...                  # Други страници
├── styles/
│   └── templates.css # CSS custom properties (--token-*) за 3 шаблона x 2 теми
├── templates/
│   └── registry.js  # Централен регистър и метаданни на CMS шаблоните
├── index.css        # Tailwind v4 @theme inline токенизация и глобални light/dark правила
├── main.jsx         # Входна точка на приложението (Mounting)
└── App.jsx          # Главен компонент с <AppShell> и маршрутизацията
```

## Модел на данните (Firestore - на базата на първоначалния SQL дизайн)

Архитектурата на данните трябва да бъде адаптирана от първоначалния релационен SQL модел към NoSQL модела на Firestore.

### Колекции (Предложени)

1.  **`users`** (Имплементирана)
    *   Съхранява вложена (nested) профилна информация за потребителите (`auth.email`, `profile.nickname`, `profile.location` {city_bg/en, country_bg/en}, `profile.bio_bg/en`, `status.level`, `preferences`), както и активния списък за пазаруване (`shopping_list`) и конфигурираните магазини (`shopping_groups`, масив с гарантирана системна група `'general'`).
    *   *Под-колекция `users/{uid}/pantry`:* Наличности на потребителя.
    *   *Под-колекция `users/{uid}/shopping_history/{tripId}` (Имплементирана, строго непроменима):* Архивирани приключени пазарувания (`completedAt`, `note`, `totalAmount`, `currency: 'EUR'`, `addedToPantryCount`, `skippedNonCatalogCount`, `groupsSnapshot`, `itemsSnapshot`). В `firestore.rules`: `allow read, create, delete: if isOwnerOfDoc(userId) || isAdminOrOwner(); allow update: if false;`. За гости данните се пазят локално в `localStorage['shopping_list']`, `localStorage['shopping_groups']` и `localStorage['shopping_history']`.
2.  **`recipes`** (Имплементирана)
    *   Съдържа детайли за рецептите (време за приготвяне, порции, стъпки, категории).
    *   Схема включва: `category_id` (водеща категория), `category_ids` (масив от всички избрани категории), `sub_category_id`, `calories_per_serving`, `ingredients` (списък от продукти или вложени рецепти `type: 'recipe'`, `recipe_id`, мерни единици, локализирани бележки), `needs_translation` (флаг за превод).
3.  **`ingredients`**
    *   База с данни за всички възможни съставки (калории, макронутриенти).
    *   *Под-колекции:* `translations`.
4.  **`user_pantry` (или `user_inventory`)**
    *   Запазва наличностите на всеки потребител (съставка, количество, срок на годност).
5.  **`shopping_lists`**
    *   Списъци за пазаруване, генерирани от потребителите.
6.  **`meal_plans`**
    *   Планирани хранения от потребителите.
7.  **`measurements`** (Имплементирана)
    *   Използва четими `unit_id` като ключ на документа (напр. `tablespoon`).
    *   Съдържа вложена структура за конверсии (`conversions.metric`, `conversions.imperial`) и категории (`mass`, `volume`, `count`, `custom`).
8.  **`activity_logs`** (Имплементирана)
    *   Дневник на всички действия (userId, userEmail, action, details, timestamp).
9.  **`recipe_versions`** (Имплементирана)
    *   Архив на предишни версии на рецепти, продукти и мерни единици за сигурно възстановяване.
10. **`community_posts`** (Имплементирана)
    *   Единствен източник на истина (Source of Truth) за Гурме Общност (`/community`). Всеки пост се съхранява като отделен документ `community_posts/{postId}` с атомарни операции за харесвания (`arrayUnion`/`arrayRemove`), транзакции за коментари/реакции и поддръжка на soft-delete (`is_deleted: true` с одит запис в `activity_logs`, видим и възстановим само за Администратор/Собственик; физическо изтриване само от Администратор/Собственик).
11. **`settings` (`settings/appearance`, `settings/ai_config`, `settings/gourmet_events`)** (Имплементирана)
    *   `settings/appearance` съхранява глобалния активен CMS шаблон (`templateId`: `'artisan-gold' | 'editorial-bistro' | 'fresh-market'`, `updatedAt`, `updatedBy`). В `firestore.rules` четенето е публично (`allow read: if true`), а записът е разрешен единствено за `ADMIN` и `OWNER` (`isAdminOrOwner()`).

### Firebase Storage Структура
*   `profiles/{uid}/avatar_{timestamp}.jpg`: Профилни снимки на потребителите (max 800px).
*   `recipes/{slug}/{type}_{timestamp}.jpg`: Снимки на рецепти (main, extra1, extra2) (max 800px).

## Основни модули и интеграции

*   **Автентикация и Роли:** `AuthContext` управлява 5 потребителски роли: Гост, Потребител, Модератор, Администратор и Собственик (OWNER). Йерархията осигурява гранулиран контрол върху чувствителни модули като потребителски данни и архиви.
*   **Интернационализация:** `i18next` управлява преводите. Преводите на интерфейса се зареждат локално, докато съдържанието генерирано от потребители (рецепти, съставки) се извлича от базата данни (Firestore).
*   **Стилизация и CMS шаблони:** Tailwind CSS v4 (`@theme inline` в `src/index.css`) + CSS custom properties в `src/styles/templates.css` управляват динамично Тъмната и Светлата тема за 3 визуални шаблона (`artisan-gold`, `editorial-bistro`, `fresh-market`) без потребителски override на шаблона в профила.
*   **Списък за пазаруване (`/shopping-list`) & `AppContext` разширения:**
    *   `src/lib/shoppingListUtils.js` централизира `normalizeShoppingItem`, `normalizeShoppingList`, `normalizeShoppingGroups`, `moveItemInGroup`, `resolveCatalogIngredient`, `matchCatalogByExactName`, `buildHistoryTripPayload` и `copyTripItemsForActiveList` с пълна обратна съвместимост към `RecipeDetail.jsx`, `WeeklyMenuPlanner.jsx`, `WinePairing.jsx` и `AIIngredientsSearch.jsx`.
    *   `AppContext.jsx` синхронизира `ingredientsList` (с `ensureIngredientsLoaded()`), `measurementsList`, `shoppingGroups`, `shoppingHistory`, нормализирания `shoppingList`/`setShoppingList` и предоставя `deleteShoppingGroup`, `addShoppingItemsToPantry` (пише единствено каталожни съставки в Килера с агрегиране и alias-aware `convertToTargetUnit`), `completeShoppingTrip` (архивира непроменим запис и изчиства активния списък) и `copyHistoryTripToShoppingList`.
    *   **Точки за вход (Entry Points):** Drawer менютата (`DesktopHeader.jsx`, `Header.jsx`, `EditorialMobileShell.jsx`, `FreshMarketMobileNav.jsx`), мобилните долни навигации (`Navigation.jsx`, `EditorialMobileShell.jsx`, `FreshMarketMobileNav.jsx`) и компактната карта в `/saved` (`SavedRecipes.jsx`). Горната 1-редова лента в `DesktopHeader.jsx` остава непроменена (само `/` и логнат `/community`).
*   **Оптимизация на ресурси:** Използва се `Canvas API` (`imageUtils.js`) за автоматично мащабиране на изображенията на клиента преди качване в Storage.
*   **Таксономия:** Статични JSON-базирани структури (`src/data/`) за Кухни и Категории рецепти, които осигуряват консистентност в цялото приложение.

## Многоезичен модел за въвеждане и редактиране на данни (Multilingual Data Entry Paradigm)

За да се осигури безупречно потребителско изживяване и структурна съвместимост в цялата база данни, е въведен следният златен стандарт:

1. **Водещ/Универсален език (Universal Base Language):**
   * **Английският език (`EN`)** е глобалният свързващ език в базата данни за цялата международна система.

2. **При потребител с английски език (`EN`):**
   * Навсякъде във формите за въвеждане и редакция (Профил, Рецепти, Продукти, Групи продукти, Мерни единици) потребителят вижда **САМО полета на английски език**.
   * Не се показват полета на други езици.
   * При запис, въведената информация на английски се копира автоматично и в останалите езикови полета, за да се гарантира, че базата данни никога не остава с празни ключови стойности.
   * При **рецептите** се маркира `needs_translation: true` с префикс за превод.

3. **При потребител с локален език (BG, IT, FR, DE):**
   * Потребителят вижда във формите **точно два езика**:
     * **Локалния му език** (напр. 🇮🇹 Италиански, 🇫🇷 Френски, 🇩🇪 Немски, 🇧🇬 Български)
     * **Английски език** (🇬🇧 English - основен международен език).
   * **Задължително попълване**: Потребителят задължително въвежда данните на английски (основен) и на своя език.
   * **Автоматично попълване при пропуснати полета (Fallback on Save)**: Ако някое локално поле е пропуснато при натискане на „Запис“, системата автоматично го попълва със стойността от английското поле.
   * **Преводни маркери при рецепти**: Само при рецептите (създаване/редакция), при автоматично запълване или липсващ локален текст се поставя съответният маркер:
     * 🇧🇬 BG: `[за превод] `
     * 🇮🇹 IT: `[per la traduzione] `
     * 🇫🇷 FR: `[à traduire] `
     * 🇩🇪 DE: `[zu übersetzen] `
     и флаг `needs_translation: true`.

4. **Обхват на парадигмата:**
   * Профил: [EditProfile.jsx](file:///c:/Users/KAMEH%20Y3YHOB/Documents/GitHub/the-best-idea-eatery/src/pages/EditProfile.jsx), [ProfileSettings.jsx](file:///c:/Users/KAMEH%20Y3YHOB/Documents/GitHub/the-best-idea-eatery/src/pages/ProfileSettings.jsx)
   * Администрация: [ManageRecipes.jsx](file:///c:/Users/KAMEH%20Y3YHOB/Documents/GitHub/the-best-idea-eatery/src/pages/admin/ManageRecipes.jsx), [ManageIngredients.jsx](file:///c:/Users/KAMEH%20Y3YHOB/Documents/GitHub/the-best-idea-eatery/src/pages/admin/ManageIngredients.jsx), [ManageIngredientGroups.jsx](file:///c:/Users/KAMEH%20Y3YHOB/Documents/GitHub/the-best-idea-eatery/src/pages/admin/ManageIngredientGroups.jsx), [ManageMeasurements.jsx](file:///c:/Users/KAMEH%20Y3YHOB/Documents/GitHub/the-best-idea-eatery/src/pages/admin/ManageMeasurements.jsx), [ManageAds.jsx](file:///c:/Users/KAMEH%20Y3YHOB/Documents/GitHub/the-best-idea-eatery/src/pages/admin/ManageAds.jsx).

5. **AI Автоматична пакетна миграция и превод (AI Batch Translation Migrator):**
   * **Разположение:** Вграден в панела „Бекъп и Сигурност“ ([BackupRecovery.jsx](file:///c:/Users/KAMEH%20Y3YHOB/Documents/GitHub/the-best-idea-eatery/src/pages/admin/BackupRecovery.jsx)) чрез [AIMultilingualMigrator.jsx](file:///c:/Users/KAMEH%20Y3YHOB/Documents/GitHub/the-best-idea-eatery/src/components/admin/AIMultilingualMigrator.jsx) и модула [aiTranslationMigrator.js](file:///c:/Users/KAMEH%20Y3YHOB/Documents/GitHub/the-best-idea-eatery/src/lib/aiTranslationMigrator.js).
   * **Безопасен ритъм и квоти (Pacing):** Използва се Gemini API с автоматично превключване между Flash модели (`gemini-2.5-flash`, `gemini-1.5-flash`, `gemini-2.0-flash`). За да не се превишава безплатният лимит от 15 RPM, заявките се изпълняват на порции с 2500ms задължителна пауза:
     * Групи продукти и Мерни единици: по 15 записа на заявка.
     * Продукти / Съставки: по 15 продукта на заявка.
     * Рецепти: по 2 рецепти на заявка (заглавие, описание, бележки към съставки и стъпки).
   * **Двойно персистиране:** Записва както вложените езикови карти `{ bg, en, it, fr, de }`, така и обратните плоски полета (`name_it`, `title_fr` и др.), и изчиства флага `needs_translation: false`.
   * **Атомарност:** Записът във Firestore се извършва пакетирано чрез `writeBatch` (до 400 записа на транзакция). Поддържа се симулация (Dry Run), пауза, продължаване и аварийно спиране.

## 6. Детерминиран кулинарен двигател за наличности („Какво да сготвя сега?“)

За да реализира бързо и безплатно съпоставяне ПРЕДИ извикване на генеративен AI модел, системата разполага със специализиран алгоритмичен двигател (`src/lib/recipeMatcherEngine.js`):

1. **Базови трайни продукти (Pantry Staples):**
   * Разпознава 22 ключови базови съставки (сол, черен пипер, вода, олио, зехтин, захар, оцет и техните синоними на BG и EN).
   * Базовите продукти са маркирани с `isStaple: true` и не увеличават броя на липсващите съставки. Рецепта, на която липсва само сол или олио, се счита за 100% готова за готвене.

2. **Нормализация и многоезично съпоставяне (`matchesPantryItem`):**
   * Съпоставя по ID, `ingredient_id`, `slug` и локализирани имена (`name_bg`, `name_en`, речник `name`).
   * Изчиства множествени форми и кулинарни вариации (напр. „яйца“ -> „яйце“, „домати“ -> „домат“).

3. **Тристепенна класификация на рецептите (`classifyRecipes`):**
   * 🟢 **Ниво 1: 100% Готови за готвене (`ready`)**: Всички основни съставки са налични в килера (0 липсващи не-staple продукта).
   * 🟡 **Ниво 2: Липсва точно 1 съставка (`missing_one`)**: Потребителят може да сготви ястието веднага след набавяне на 1 продукт или да попита Chef AI за замяна.
   * 🟠 **Ниво 3: Липсват от 2 до 5 съставки („Готови за пазаруване“ - `shopping_ready`)**: За потребители, готови да пазаруват. Изисква се поне 1 съществена налична съставка в килера, за да се гарантира смислена кулинарна основа.

4. **Пулсираща ротация („🔄 Други предложения“):**
   * `getRotatedBatch(recipes, page, size)` осигурява плавно превъртане на партиди от по 3-4 рецепти при кликване на бутона за алтернативи, без да се налага презареждане на страницата.

5. **Мост към Chef AI:**
   * Интегриран директен параметър `location.state.autoPrompt` към `/ai-assistant` за автоматично стартиране на диалог с Шеф AI при желание за съвет или замяна на липсваща съставка.

## 7. CMS двигател за външен вид, токенизация и многошаблонни обвивки

1. **CSS Custom Properties (`src/styles/templates.css`) & Tailwind v4 `@theme inline` (`src/index.css`):**
   * `src/styles/templates.css` дефинира пълния набор от `--token-*` променливи (`--token-bg-main`, `--token-bg-surface`, `--token-bg-elevated`, `--token-primary`, `--token-primary-dark`, `--token-primary-light`, `--token-primary-hover`, `--token-on-primary`, `--token-secondary`, `--token-secondary-bg`, `--token-text-primary`, `--token-text-secondary`, `--token-text-muted`, `--token-border`, `--token-border-strong`, `--token-font-body`, `--token-font-heading`, `--token-radius-card`, `--token-radius-btn`, `--token-shadow-card`) за 3 шаблона × 2 теми (`html[data-template="..."].dark` и `.light`, с `:root` резервна стойност `artisan-gold` dark), както и помощните класове `.tpl-card`, `.tpl-btn` и scoped правила за `Playfair Display` и `1px` разделители при `editorial-bistro`.
   * Статичните `colors` и `fontFamily` блокове са премахнати от `tailwind.config.js`, така че блокът `@theme inline` в `src/index.css` е единственият източник на истина (22 токена за `--color-*` и `--font-*`, сочещи към `var(--token-*)`), което позволява на Tailwind v4 да компилира opacity модификаторите чрез нативен `color-mix`.
   * Правилата в `html.light` и SunEditor стиловете в `src/index.css` използват `var(--token-*)`, а специфичното 1/3 закръгляване и златисти сенки/градиенти са строго ограничени до `html[data-template="artisan-gold"]`.

2. **Регистър на шаблоните (`src/templates/registry.js`) и `ThemeContext.jsx`:**
   * `src/templates/registry.js` експортира `DEFAULT_TEMPLATE_ID` (`'artisan-gold'`), `TEMPLATE_IDS`, `TEMPLATES`, `TEMPLATES_BY_ID`, `normalizeTemplateId` и `getTemplateMeta`.
   * `src/context/ThemeContext.jsx` запазва личния Dark/Light превключвател (`app_theme` в `localStorage` и `users/{uid}.preferences.theme`) и добавя слушател в реално време `onSnapshot(doc(db, 'settings', 'appearance'), ...)` за глобалния `templateId` и `templateMeta`, като синхронизира `document.documentElement.dataset.template` и `localStorage.app_template`.
   * При липсващ документ в snapshot се проверява `!snap.metadata?.fromCache`, за да се предотврати изтриване на кеширания в `localStorage` шаблон при офлайн режим или първоначално зареждане от кеш.
   * **Без потребителски override:** Единствено `OWNER` / `ADMIN` сменят глобалния шаблон през `ManageAppearance.jsx` (`/admin/appearance`); профилните страници (`ProfileSettings.jsx`, `EditProfile.jsx`) не съдържат превключвател на шаблони.

3. **Многошаблонна Shell архитектура (`src/components/shells/`):**
   * `AppShell.jsx` обвива маршрутите в `src/App.jsx`, рендерира `<GDPRConsent />` и `<AdBanner />`, и избира активния Desktop/Mobile интерфейс според `templateId`:
     * `artisan-gold`: `Header.jsx` + `Navigation.jsx` (Mobile) / `DesktopHeader.jsx` + `DesktopFooter.jsx` (Desktop).
     * `editorial-bistro`: `EditorialMobileShell.jsx` (Mobile с лого и минималистична лента) / Desktop с единния `DesktopHeader` (1-редов хедър + лого + Drawer) и `<DesktopFooter />` (`EditorialDesktopHeader.jsx` вече не се използва в `AppShell.jsx`).
     * `fresh-market`: `FreshMarketMobileNav.jsx` (Mobile с плаваща „Island“ долна лента) / Desktop с единния `DesktopHeader` (1-редов хедър + Drawer) и `<DesktopFooter />` (страничното меню `FreshMarketSidebarLayout.jsx` вече не се използва).

## Модел на потока на данните (Data Flow)

1.  Потребителят взаимодейства с UI (React компоненти в `src/pages/`).
2.  Компонентите използват React Context (от `src/context/`) или локален State за управление на състоянието.
3.  За мрежови заявки и работа с базата данни се използват функции/сървиси, които комуникират с Firebase API (конфигуриран в `src/lib/firebase.js`).
4.  Промените в базата данни (Firestore) се отразяват обратно в UI чрез слушатели в реално време (Real-time listeners) или при повторно извличане на данните.

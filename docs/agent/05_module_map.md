# Карта на модулите (Module Map)

Този документ описва основните логически модули в приложението и как те са свързани.

## 1. Core / Основен модул
*   **Локация:** `src/App.jsx`, `src/main.jsx`, `src/styles/templates.css`, `src/index.css`
*   **Отговорности:** Маршрутизация (React Router) обвита в `<AppShell>`, инициализация на приложението, глобални доставчици на контекст (Context Providers), Tailwind v4 `@theme inline` токенизация и CSS custom properties за 3-те CMS шаблона в Тъмна и Светла тема.
*   **Връзки:** Извиква `<AppShell>` (`src/components/shells/AppShell.jsx`) и всички страници от `src/pages/`.

## 2. Shared Components & Multi-Template Shells / Споделени компоненти и обвивки
*   **Локация:** `src/components/`, `src/components/shells/`
*   **Основни компоненти:** `Header.jsx`, `Navigation.jsx`, `DesktopHeader.jsx`, `DesktopFooter.jsx`, `GDPRConsent.jsx`, `AdBanner.jsx`, `NotificationCenter.jsx`, `ProtectedRoute.jsx`
*   **Многошаблонни обвивки (`src/components/shells/`):**
    *   `AppShell.jsx`: Избира активния Desktop/Mobile интерфейс според глобалния CMS шаблон от `ThemeContext`.
    *   `EditorialDesktopHeader.jsx`, `EditorialMobileShell.jsx`: Мобилна обвивка за `editorial-bistro` (лого `/favicon.png`, `Playfair Display`, `1px` разделители, Drawer и минималистична долна лента). На десктоп `editorial-bistro` използва единния `DesktopHeader` с лого и Drawer (`EditorialDesktopHeader.jsx` остава в кода неизползван).
    *   `FreshMarketSidebarLayout.jsx`, `FreshMarketMobileNav.jsx`: Мобилна обвивка за `fresh-market` (заоблен горен хедър + плаваща „Island“ навигация). На десктоп `fresh-market` използва единния `DesktopHeader`; `FreshMarketSidebarLayout.jsx` е оставен в кода, но не се използва в `AppShell.jsx`.
*   **Отговорности:** Предоставяне на унифициран, адаптивен UI за навигация, търсене, езици, теми и заглавна част за всички 3 шаблона. Входовете за `/shopping-list` са разположени в Drawer менютата (`DesktopHeader.jsx`, `Header.jsx`, `EditorialMobileShell.jsx`, `FreshMarketMobileNav.jsx`) и мобилните долни ленти (`Navigation.jsx`, `EditorialMobileShell.jsx`, `FreshMarketMobileNav.jsx`), докато горната 1-редова лента в `DesktopHeader.jsx` остава строго с `/` (Рецепти) и логнат `/community` (Общност).
*   **Връзки:** Обвиват всички маршрути в `src/App.jsx` и взаимодействат с `ThemeContext`, `AuthContext` и `AppContext`.

## 3. Pages / Страници (Изгледи)
*   **Локация:** `src/pages/`
*   **Основни компоненти и статус на локализацията (i18n):**
    *   `Home.jsx`: Начална страница (шаблон-адаптивни Hero и карти за `artisan-gold`, `editorial-bistro` и `fresh-market`, бързи връзки, филтри, рецепти) [✅ Напълно локализиран: EN, ES, IT, FR, DE, BG]
    *   `Login.jsx`: Вход и регистрация, избор на език, възстановяване на парола [✅ Напълно локализиран: EN, ES, IT, FR, DE, BG]
    *   `TermsOfService.jsx`: Общи условия [✅ Напълно локализиран: EN, ES, IT, FR, DE, BG]
    *   `PrivacyPolicy.jsx`: Политика за поверителност [✅ Напълно локализиран: EN, ES, IT, FR, DE, BG]
    *   `ProfileSettings.jsx`, `EditProfile.jsx`: Настройки и редакция на профил [✅ Напълно локализирани: EN, ES, IT, FR, DE, BG + Многоезичен модел за въвеждане на данни]
    *   `admin/ManageAppearance.jsx`: Глобален CMS избор на визуален шаблон (`artisan-gold`, `editorial-bistro`, `fresh-market`), палитри и Live Preview с Dark/Light превключвател (само за `OWNER` и `ADMIN`) [✅ Напълно локализиран: EN, ES, IT, FR, DE, BG]
    *   `admin/ManageMeasurements.jsx`: Управление на мерни единици [✅ Напълно локализиран: EN, ES, IT, FR, DE, BG + Многоезичен модел за въвеждане на данни]
    *   `admin/ManageIngredientGroups.jsx`: Управление на групи продукти [✅ Напълно локализиран: EN, ES, IT, FR, DE, BG + Многоезичен модел за въвеждане на данни]
    *   `admin/ManageIngredients.jsx`: Управление на продукти и съставки [✅ Напълно локализиран: EN, ES, IT, FR, DE, BG + Многоезичен модел за въвеждане на данни]
    *   `admin/ManageCuisines.jsx`: Управление на кухни [✅ Напълно локализиран: EN, ES, IT, FR, DE, BG + Многоезичен модел за въвеждане на данни + CSV + Миграция]
    *   `admin/ManageRecipes.jsx`: Управление на рецепти [✅ Напълно локализиран: EN, ES, IT, FR, DE, BG + Многоезичен модел за въвеждане на данни]
    *   `admin/ManageAIConfig.jsx`: Управление на Google Gemini модели и API настройки [✅ Напълно локализиран: EN, ES, IT, FR, DE, BG + Директна Firestore синхронизация + Тест на живо + Инспектор]
    *   `CookingProgress.jsx`, `DietaryProfileEdit.jsx`, `OrderHistory.jsx`: Прогрес, диетичен профил, кулинарен дневник [✅ Напълно локализирани: EN, ES, IT, FR, DE, BG]
    *   `RecipeDetail.jsx`: Детайли за рецепта [✅ Напълно локализиран: EN, ES, IT, FR, DE, BG + Интерактивен тогъл за имперски/метрични единици]
    *   `Pantry.jsx`: Дигитален Килер [✅ Напълно локализиран: EN, ES, IT, FR, DE, BG + Имперски единици според профила + Умно съпоставяне на наличности]
    *   `SavedRecipes.jsx`: Запазени рецепти и компактна обобщаваща карта с брояч и директен бутон към `/shopping-list` [✅ Напълно локализиран: EN, ES, IT, FR, DE, BG]
    *   `ShoppingList.jsx` (`/shopping-list`): Самостоятелен списък за пазаруване (Нормален изглед + Focus Mode, групи по магазини, 6-езичен autocomplete от `ingredients`, DnD & пренареждане, каталожно-само прехвърляне в Килера, модал за приключване и read-only История) [✅ Напълно локализиран: EN, ES, IT, FR, DE, BG + 3 CMS шаблона × 2 теми]
    *   `RecipeCustomization.jsx`, `CookingMode.jsx`, `RecipeSearchResults.jsx`, `WinePairing.jsx`: Рецепти и кулинарни изгледи [✅ Напълно локализирани: EN, ES, IT, FR, DE, BG]
    *   `AIAssistant.jsx`: Chef AI Кулинарен Асистент [✅ Напълно локализиран: EN, ES, IT, FR, DE, BG + Интегрирана имперска/метрична система в промпта]
    *   `IngredientScanner.jsx`: Интелигентен визуален скенер за съставки [✅ Напълно локализиран: EN, ES, IT, FR, DE, BG + Реална Gemini Vision интеграция + Smart Matching]
    *   `AIIngredientsSearch.jsx`: Интелигентен кулинарен хъб „Какво да сготвя сега?“ [✅ Напълно локализиран: EN, ES, IT, FR, DE, BG + Детерминиран 3-степенен алгоритъм с килер, базови подправки, ротация и мост към Chef AI]
    *   `WeeklyMenuPlanner.jsx`: Седмичен планьор на менюто [✅ Напълно локализиран: EN, ES, IT, FR, DE, BG]
    *   `CuisinesExplorer.jsx`, `SeasonalMenu.jsx`, `GourmetCommunity.jsx`, `GourmetEvents.jsx`, `AdvertiseInfo.jsx`: Общност, събития, сезонни менюта и кухни [✅ Напълно локализирани: EN, ES, IT, FR, DE, BG]
    *   `AdminDashboard.jsx`, `admin/*` (DataDashboard, ManageUsers, Moderation, ManageAds, ManageEvents, ActivityLog, BackupRecovery): Административни модули и табла [✅ Напълно локализирани: EN, ES, IT, FR, DE, BG]

## 4. Services, Templates & Data (Firebase, CMS Templates & Achievements)
*   **Локация:** `src/templates/registry.js`, `src/styles/templates.css`, `src/lib/firebase.js`, `src/lib/analytics.js`, `src/lib/activityLogger.js`, `src/lib/communityUtils.js`, `src/lib/priceUpdater.js`, `src/lib/recipeDraftConverter.js`, `src/lib/geminiClient.js`, `src/lib/ingredientMatcher.js`, `src/lib/recipeMatcherEngine.js`, `src/lib/wineMatcher.js`, `src/lib/shoppingListUtils.js`, `src/lib/moderationUtils.js`, `src/lib/imageUtils.js`, `src/lib/localeUtils.js`, `src/lib/unitConverter.js`, `src/components/admin/PriceUpdateModal.jsx`, `src/components/SunEditorField.jsx`, `src/data/achievements.js`, `src/data/wines.js`
*   **Отговорности:** Регистър на глобалните CMS шаблони (`registry.js`: `DEFAULT_TEMPLATE_ID`, `TEMPLATE_IDS`, `TEMPLATES`, `normalizeTemplateId`, `getTemplateMeta`) и токен-базирани стилове (`templates.css`), инициализация на Firebase SDK, комуникация с Google Gemini AI (с Firestore синхронизация на модели, строго времево ограничение 10s AbortController и мултимодален Vision анализ), партидно AI обновяване на средни европейски цени на продукти в EUR (`priceUpdater.js` + `PriceUpdateModal.jsx`), атомарни операции и soft-delete архивиране на публикации в `community_posts/{postId}` (`communityUtils.js`), детерминиран двигател за съпоставяне на съставки и рецепти от килера (`recipeMatcherEngine.js`) с класификация в 3 нива и базови подправки (staples), сомелиерски алгоритъм за винено съчетаване (`wineMatcher.js`), чист помощен модул за списъка за пазаруване (`shoppingListUtils.js`: нормализация, групи магазини/шаблони, `moveItemInGroup`, `resolveCatalogIngredient`, непроменим архив и копиране), интелигентно съпоставяне на съставки с точкова система (Exact match, граматична нормализация и санкциониране на деривати), глобално логване на действията (вкл. `forceLog` за одит на общността), AI модерация на изображения, многоезична локализация (BG, EN, ES, IT, FR, DE), двупосочно конвертиране между метрични и имперски мерни единици с кулинарно закръгляване и съпоставяне на наличности, преоразмеряване и дефиниция/оценка на кулинарните медали и постижения.
*   **Връзки:** Използва се в цялото приложение за данни, сигурност, многоезичие, прогрес и оптимизация.

## 5. i18n (Интернационализация)
*   **Локация:** `src/i18n.js` (конфигурация), `src/locales/{bg,en,es,it,fr,de}.json` (речници)
*   **Отговорности:** Управление на преводите на 6 езика (EN, ES, IT, FR, DE, BG) с 100% паритет на ключовете, разпознаване на езика от браузъра/устройството, синхронизация с потребителския профил (`preferences.language`).
*   **Връзки:** Интегриран в `src/main.jsx` и достъпен навсякъде чрез `useTranslation()`.

## 6. Context/State Management (`src/context/`)
*   **Локация:** `src/context/AuthContext.jsx`, `src/context/AppContext.jsx`, `src/context/ThemeContext.jsx`, `src/constants/roles.js`
*   **Отговорности:** Глобално управление на потребителската сесия и RBAC роли (`AuthContext`), данни за рецепти/килер/списък (`AppContext` — вкл. `shoppingGroups` в `users/{uid}.shopping_groups`, `shoppingHistory` от непроменимата подколекция `users/{uid}/shopping_history/{tripId}`, `ingredientsList`, `measurementsList`, `addShoppingItemsToPantry`, `completeShoppingTrip`, `copyHistoryTripToShoppingList`, `deleteShoppingGroup`), както и персонален превключвател Тъмна/Светла тема + real-time `onSnapshot(doc(db, 'settings', 'appearance'))` синхронизация на глобалния CMS шаблон (`templateId`, `templateMeta`, `document.documentElement.dataset.template`) с `!snap.metadata?.fromCache` защита в `ThemeContext.jsx`.
*   **Връзки:** Извиква се от компонентите/страниците чрез хукове (`useAuth`, `useApp`, `useTheme`).

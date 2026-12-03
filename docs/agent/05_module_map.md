# Карта на модулите (Module Map)

Този документ описва основните логически модули в приложението и как те са свързани.

## 1. Core / Основен модул
*   **Локация:** `src/App.jsx`, `src/main.jsx`
*   **Отговорности:** Маршрутизация (React Router), инициализация на приложението, глобални доставчици на контекст (Context Providers).
*   **Връзки:** Извиква всички страници от `src/pages/`.

## 2. Shared Components / Споделени компоненти
*   **Локация:** `src/components/`
*   **Основни компоненти:** `Header.jsx`, `Navigation.jsx`
*   **Отговорности:** Предоставяне на унифициран UI за навигация и заглавна част.
*   **Връзки:** Използват се в повечето страници (`src/pages/`).

## 3. Pages / Страници (Изгледи)
*   **Локация:** `src/pages/`
*   **Основни компоненти и статус на локализацията (i18n):**
    *   `Home.jsx`: Начална страница (Hero, бързи връзки, филтри, рецепти) [✅ Напълно локализиран: EN, IT, FR, DE, BG]
    *   `Login.jsx`: Вход и регистрация, избор на език, възстановяване на парола [✅ Напълно локализиран: EN, IT, FR, DE, BG]
    *   `TermsOfService.jsx`: Общи условия [✅ Напълно локализиран: EN, IT, FR, DE, BG]
    *   `PrivacyPolicy.jsx`: Политика за поверителност [✅ Напълно локализиран: EN, IT, FR, DE, BG]
    *   `ProfileSettings.jsx`, `EditProfile.jsx`: Настройки и редакция на профил [✅ Напълно локализирани: EN, IT, FR, DE, BG + Многоезичен модел за въвеждане на данни]
    *   `admin/ManageMeasurements.jsx`: Управление на мерни единици [✅ Напълно локализиран: EN, IT, FR, DE, BG + Многоезичен модел за въвеждане на данни]
    *   `admin/ManageIngredientGroups.jsx`: Управление на групи продукти [✅ Напълно локализиран: EN, IT, FR, DE, BG + Многоезичен модел за въвеждане на данни]
    *   `admin/ManageIngredients.jsx`: Управление на продукти и съставки [✅ Напълно локализиран: EN, IT, FR, DE, BG + Многоезичен модел за въвеждане на данни]
    *   `admin/ManageCuisines.jsx`: Управление на кухни [✅ Напълно локализиран: EN, IT, FR, DE, BG + Многоезичен модел за въвеждане на данни + CSV + Миграция]
    *   `admin/ManageRecipes.jsx`: Управление на рецепти [✅ Напълно локализиран: EN, IT, FR, DE, BG + Многоезичен модел за въвеждане на данни]
    *   `admin/ManageAIConfig.jsx`: Управление на Google Gemini модели и API настройки [✅ Напълно локализиран: EN, IT, FR, DE, BG + Директна Firestore синхронизация + Тест на живо + Инспектор]
    *   `CookingProgress.jsx`, `DietaryProfileEdit.jsx`, `OrderHistory.jsx`: Прогрес, диетичен профил, кулинарен дневник [✅ Напълно локализирани: EN, IT, FR, DE, BG]
    *   `RecipeDetail.jsx`: Детайли за рецепта [✅ Напълно локализиран + Интерактивен тогъл за имперски/метрични единици]
    *   `Pantry.jsx`: Дигитален Долап [✅ Напълно локализиран + Имперски единици според профила + Умно съпоставяне на наличности]
    *   `SavedRecipes.jsx`: Запазени рецепти и списък за пазаруване [✅ Напълно локализиран + Динамично форматиране и конвертиране на мерни единици]
    *   `RecipeCustomization.jsx`, `CookingMode.jsx`, `RecipeSearchResults.jsx`, `WinePairing.jsx`: Рецепти и кулинарни изгледи [✅ Напълно локализирани: EN, IT, FR, DE, BG]
    *   `AIAssistant.jsx`: Chef AI Кулинарен Асистент [✅ Напълно локализиран + Интегрирана имперска/метрична система в промпта]
    *   `IngredientScanner.jsx`: Интелигентен визуален скенер за съставки [✅ Напълно локализиран + Реална Gemini Vision интеграция + Smart Matching]
    *   `AIIngredientsSearch.jsx`: Интелигентен кулинарен хъб „Какво да сготвя сега?“ [✅ Напълно локализиран: EN, IT, FR, DE, BG + Детерминиран 3-степенен алгоритъм с килер, базови подправки, ротация и мост към Chef AI]
    *   `WeeklyMenuPlanner.jsx`: Седмичен планьор на менюто [✅ Напълно локализиран: EN, IT, FR, DE, BG]
    *   `CuisinesExplorer.jsx`, `SeasonalMenu.jsx`, `GourmetCommunity.jsx`, `GourmetEvents.jsx`, `AdvertiseInfo.jsx`: Общност, събития, сезонни менюта и кухни [✅ Напълно локализирани: EN, IT, FR, DE, BG]
    *   `AdminDashboard.jsx`, `admin/*` (ManageUsers, Moderation, ManageAds, ManageEvents, ActivityLog, BackupRecovery): Административни модули и табла [✅ Напълно локализирани: EN, IT, FR, DE, BG]

## 4. Services & Config & Data (Firebase & Achievements)
*   **Локация:** `src/lib/firebase.js`, `src/lib/analytics.js`, `src/lib/activityLogger.js`, `src/lib/communityUtils.js`, `src/lib/priceUpdater.js`, `src/lib/recipeDraftConverter.js`, `src/lib/geminiClient.js`, `src/lib/ingredientMatcher.js`, `src/lib/recipeMatcherEngine.js`, `src/lib/wineMatcher.js`, `src/lib/moderationUtils.js`, `src/lib/imageUtils.js`, `src/lib/localeUtils.js`, `src/lib/unitConverter.js`, `src/components/admin/PriceUpdateModal.jsx`, `src/components/SunEditorField.jsx`, `src/data/achievements.js`, `src/data/wines.js`
*   **Отговорности:** Инициализация на Firebase SDK, комуникация с Google Gemini AI (с Firestore синхронизация на модели, строго времево ограничение 10s AbortController и мултимодален Vision анализ), партидно AI обновяване на средни европейски цени на продукти в EUR (`priceUpdater.js` + `PriceUpdateModal.jsx`), атомарни операции и soft-delete архивиране на публикации в `community_posts/{postId}` (`communityUtils.js`), детерминиран двигател за съпоставяне на съставки и рецепти от килера (`recipeMatcherEngine.js`) с класификация в 3 нива и базови подправки (staples), сомелиерски алгоритъм за винено съчетаване (`wineMatcher.js`), интелигентно съпоставяне на съставки с точкова система (Exact match, граматична нормализация и санкциониране на деривати), глобално логване на действията (вкл. `forceLog` за одит на общността), AI модерация на изображения, многоезична локализация (BG, EN, ES, IT, FR, DE), двупосочно конвертиране между метрични и имперски мерни единици с кулинарно закръгляване и съпоставяне на наличности, преоразмеряване и дефиниция/оценка на кулинарните медали и постижения.
*   **Връзки:** Използва се в цялото приложение за данни, сигурност, многоезичие, прогрес и оптимизация.

## 5. i18n (Интернационализация)
*   **Локация:** `src/i18n.js` (конфигурация), `src/locales/{bg,en,it,fr,de}.json` (речници)
*   **Отговорности:** Управление на преводите на 5 езика (EN, IT, FR, DE, BG), разпознаване на езика от браузъра/устройството, синхронизация с потребителския профил (`preferences.language`).
*   **Връзки:** Интегриран в `src/main.jsx` и достъпен навсякъде чрез `useTranslation()`.

## 6. Context/State Management (`src/context/`)
*   **Локация:** `src/context/`, `src/constants/roles.js`
*   **Отговорности:** Глобално управление на състоянието (потребителска сесия и роли) и дефиниция на RBAC нивата.
*   **Връзки:** Извиква се от компонентите/страниците чрез хукове (като `useAuth`).

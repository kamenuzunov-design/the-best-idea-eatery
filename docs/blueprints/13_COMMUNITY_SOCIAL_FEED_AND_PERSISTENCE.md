# Blueprint 13: Устойчива Социална Общност, Персистиране по Документи и Soft-Delete Одит (Community Social Feed & Persistence)

## 1. Концепция, Бизнес Стойност и Критични Анти-Патерни

Този модул дефинира стандарт за изграждане на **реалновремева социална общност (`/community`)** в уеб и мобилни приложения с Firebase Firestore, проектиран така, че **нито една публикация, коментар или харесване да не може да бъде загубена** при конкурентна работа, офлайн кеш или административни промени.

### Защо е важна тази архитектура (Критични анти-патерни, които да избягваме)
При първоначални прототипи на социални емисии често се допускат следните грешки, водещи до директна загуба на данни:

1. **Анти-патерн №1: Съхраняване на всички постове в един общ документ с масив (напр. `campaigns/community_feed.posts[]`)**
   - *Проблем:* При всяко харесване, коментар или нов пост клиентът презаписва целия масив с локалното си копие. Двама едновременни потребители взаимно презаписват и изтриват действията си, а документът бързо доближава лимита на Firestore от 1 MB.
   - *Решение:* Всеки пост е **самостоятелен документ** в колекция `community_posts/{postId}`.
2. **Анти-патерн №2: Автоматично записване на демо данни при празен snapshot или липсващ документ (`!snap.exists()`)**
   - *Проблем:* При временен проблем с мрежата или празен локален кеш (`snap.metadata.fromCache === true`), клиентът може да сметне базата за празна и да презапише целия поток само с примерните (демо) записи.
   - *Решение:* Празнотата се проверява **само** при потвърден сървърен отговор (`!snap.metadata.fromCache`), а seed/миграция се изпълняват еднократно и без презаписване на съществуващи документи.
3. **Анти-патерн №3: Директно физическо изтриване (`deleteDoc`) от автори и модератори без следа**
   - *Проблем:* Случайно или злонамерено изтриване премахва безвъзвратно дискусии и доказателства без отчетност.
   - *Решение:* Обикновените автори и модератори извършват **Soft-Delete** (`is_deleted: true`), докато единствено **Администратор (`admin`)** и **Собственик (`owner`)** виждат архивирания статус, могат да **възстановят** поста или да го **изтрият физически** — като всяко действие оставя задължителен запис в одит дневника (`activity_logs`).
4. **Анти-патерн №4: Многократна миграция от стар архив без флаг за приключване**
   - *Проблем:* Ако старият масив не е маркиран с `migratedToCollection: true`, физически изтрити постове могат да „възкръснат“ при следващо зареждане.
   - *Решение:* Миграцията се извършва еднократно (само за липсващи ID-та) и маркира `migratedToCollection: true` в източника.

---

## 2. Абстрактна Схема на Данните (Firestore)

### 2.1. Колекция `community_posts/{postId}` (Единствен източник на истина)
Всеки документ представлява една публикация и съдържа вградените харесвания, коментари и метаданни за модерация и изтриване:

```json
{
  "id": "post_1732800000_x7k2p",
  "postType": "user_post | new_entity_announcement",
  "authorId": "uid_12345",
  "authorEmail": "author@example.com",
  "authorName": "Иван Петров",
  "authorAvatar": "https://storage.googleapis.com/.../avatar.jpg",
  "authorRole": "user | moderator | admin | owner",
  "authorLocation": "София, България",
  "lang": "bg",
  "linkedEntityId": "entity-slug-or-id",
  "linkedEntityTitle": {
    "bg": "Свързан обект от каталога",
    "en": "Linked catalog entity",
    "es": "Elemento vinculado",
    "it": "Elemento collegato",
    "fr": "Élément lié",
    "de": "Verknüpftes Element"
  },
  "title": "Заглавие на оригиналния език",
  "caption": "Основен текст / отзив на публикацията...",
  "translations": {
    "bg": { "title": "...", "caption": "..." },
    "en": { "title": "...", "caption": "..." },
    "es": { "title": "...", "caption": "..." },
    "it": { "title": "...", "caption": "..." },
    "fr": { "title": "...", "caption": "..." },
    "de": { "title": "...", "caption": "..." }
  },
  "image": "https://storage.googleapis.com/.../post.jpg",
  "rating": 5,
  "badge": "featured | verified | custom | new_entity",
  "likes": ["uid_456", "uid_789"],
  "comments": [
    {
      "id": "cmt_1732800500_a1b2",
      "userId": "uid_789",
      "userEmail": "member@example.com",
      "userRole": "user",
      "userName": "Мария Георгиева",
      "userAvatar": "",
      "lang": "bg",
      "text": "Отличен резултат и ясен пример!",
      "translations": {
        "bg": "Отличен резултат и ясен пример!",
        "en": "Great result and clear example!"
      },
      "reportedBy": [],
      "reportsCount": 0,
      "isQuarantined": false,
      "isHiddenByModerator": false,
      "createdAt": "2026-11-29T10:00:00.000Z"
    }
  ],
  "commentsLocked": false,
  "reportedBy": [],
  "reportsCount": 0,
  "isQuarantined": false,
  "isHiddenByModerator": false,
  "is_deleted": false,
  "deletedAt": null,
  "deletedBy": null,
  "deletedByEmail": null,
  "deletedByName": null,
  "deletedByRole": null,
  "restoredAt": null,
  "restoredBy": null,
  "createdAt": "2026-11-29T09:30:00.000Z",
  "updatedAt": "2026-11-29T10:00:00.000Z"
}
```

### 2.2. Свързани колекции
- **`campaigns/community_reports`**: Списък на сигналите за нередности (вж. [02_MODERATION_AND_COMMUNITY_SAFETY.md](./02_MODERATION_AND_COMMUNITY_SAFETY.md)).
- **`activity_logs/{logId}`**: Задължителни одит записи при soft-delete, възстановяване и физическо изтриване (вж. [04_ACTIVITY_AUDIT_LOG.md](./04_ACTIVITY_AUDIT_LOG.md)).

---

## 3. Атомарни CRUD Операции, Реалновремеви Поток и Миграция (`communityUtils.js`)

Всяка операция докосва **единствено конкретния документ** `doc(db, 'community_posts', postId)`:

| Операция | Firestore механизъм | Защо предпазва от загуба на данни |
| :--- | :--- | :--- |
| **Създаване на пост** | `setDoc(doc(db, 'community_posts', post.id), post, { merge: true })` | Независим документ; никога не презаписва други постове. |
| **Редакция / превод / заключване** | `updateDoc(postRef, { ...patch, updatedAt })` | Обновява само променените полета (напр. `translations.en`, `commentsLocked`), без да докосва `likes` или `comments`. |
| **Харесване (Like / Unlike)** | `updateDoc(postRef, { likes: hasLiked ? arrayRemove(uid) : arrayUnion(uid), updatedAt })` | Атомарна сървърна операция на ниво елемент; 100 едновременни харесвания не се презаписват взаимно. |
| **Добавяне / редакция на коментар** | `runTransaction(db, async (tx) => ...)` | Чете най-актуалния `comments` масив в транзакция, добавя/филтрира/превежда коментара и записва без race condition. |
| **Синхронизация със свързан обект** | `query(collection(db, 'community_posts'), where('linkedEntityId', 'in', candidateIds))` | При промяна на заглавие/снимка/описание на основен обект в каталога обновява само свързаните постове (`candidateIds` е непразен, дедупликиран масив $\le 10$ елемента). |
| **Докладване (`submitCommunityReport`)** | `runTransaction` върху `community_posts/{postId}` | Атомарно обновява `reportedBy`, `reportsCount` и вдига `isQuarantined` при достигане на прага. |

### 3.1. Реалновремеви абонамент със защита от празен кеш
```javascript
onSnapshot(
  collection(db, 'community_posts'),
  { includeMetadataChanges: true },
  (snap) => {
    const list = snap.docs
      .map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

    // Никога не приемай празен локален кеш за празна база данни
    if (!snap.metadata.fromCache || list.length > 0) {
      feedLoadedFromServerRef.current = true;
      setPosts(list);
      setLoading(false);
    }
  }
);
```

### 3.2. Безопасна еднократна миграция (`migrateLegacyCommunityFeedIfNeeded`)
При преминаване от legacy масив (`campaigns/community_feed`) или първоначално стартиране на нов проект:
1. Изпълнява се **едва след** като автентикираната сесия е заредена и е получен сървърен snapshot (`!snap.metadata.fromCache`).
2. Проверява `legacyData.migratedToCollection === true` — ако вече е мигрирано, прекратява веднага.
3. Прехвърля в `community_posts/{p.id}` **само постове, чието ID липсва** в колекцията (`!existingIds.has(p.id)`).
4. Когато действие се изпълни от `admin` или `owner`, записва `{ migratedToCollection: true, migratedAt }` в стария документ, с което заключва миграцията завинаги.
5. Seed на примерни постове (`DEFAULT_COMMUNITY_POSTS`) се прави **единствено** ако и колекцията `community_posts`, и старият документ са потвърдено празни на сървъра и не са мигрирани.

---

## 4. Жизнен Цикъл на Изтриване: Soft-Delete, Одит и Физическо Изтриване

Системата строго разделя **скриването/маркирането от автор или модератор** от **окончателното физическо премахване**:

| Роля на извършителя | Действие при „Изтрий“ | Какво се записва във Firestore | Запис в `activity_logs` | Видимост след действието |
| :--- | :--- | :--- | :--- | :--- |
| **Автор (`user`)** или **Модератор (`moderator`)** | **Soft-Delete** (`softDeleteCommunityPost`) | `is_deleted: true`, `deletedAt`, `deletedBy`, `deletedByEmail`, `deletedByName`, `deletedByRole` | `soft_delete_community_post` (`forceLog = true`) | Скрит за гости, потребители, модератори, класации и профили. **Видим само за Админ и Собственик**. |
| **Администратор (`admin`)** или **Собственик (`owner`)** | **Възстановяване** (`restoreCommunityPost`) | `is_deleted: false`, изчистени `deleted*` полета, `restoredAt`, `restoredBy` | `restore_community_post` (`forceLog = true`) | Отново видим за всички в общността. |
| **Администратор (`admin`)** или **Собственик (`owner`)** | **Физическо изтриване** (`permanentlyDeleteCommunityPost`) | `deleteDoc(doc(db, 'community_posts', postId))` | `permanent_delete_community_post` (`forceLog = true`) | Премахнат окончателно от базата данни. |

> **Критично изискване за одит логъра (`activityLogger.js`)**: Ако системата по принцип пропуска логовете на роля `owner`, функциите за soft-delete, възстановяване и физическо изтриване **задължително** подават `forceLog = true`, за да има 100% проследимост кой и кога е изтрил или възстановил публикация.

---

## 5. UI/UX Архитектура, Многоезичност, Медии и Модерация

1. **Филтри и търсене**:
   - Двуредови табове: *Всички публикации* (`all`), *Нови обекти* (`new_entities`), *Най-харесвани* (`top_liked`), *Моите публикации* (`mine`).
   - Мигновено търсене по локализирано заглавие, текст, автор и име на свързания обект.
2. **Топ Автори / Участници (`topContributors`)**:
   - Сгъваема решетка от активни потребители (без деактивирани/изтрити акаунти), сортирана по репутационен индекс (`score + activePostsCount * 10`). Soft-deleted постовете **не** се броят.
   - При клик върху карта на участник потокът се филтрира по неговите публикации; наличен е и директен бутон към публичния профил на участника.
3. **Динамично разрешаване на профили (`usersByIdOrEmail`)**:
   - Името, аватарът, локацията и ролята на автора на пост или коментар се извличат в реално време от колекция `users` с fallback към кешираните полета в поста, така че смяната на аватар или никнейм да се отразява навсякъде веднага.
4. **Оптимизация на изображения**:
   - При качване на снимка от потребителя изображението се преоразмерява клиентски (напр. max `1080×1080`) чрез Canvas API преди качване във Firebase Storage (`community/{filename}`).
   - За постове, свързани с каталожен обект, може динамично да се използва актуалното изображение на свързания обект при липса на персонална снимка.
5. **Многоезичност (Auto + On-Demand AI превод)**:
   - При публикуване/редакция постът се превежда автоматично в поддържаните езици (`translations.{lang}`), като оригиналният език (`sourceLang`) винаги остава дословен.
   - За читатели на друг език се показва бутон *„Преведи публикацията / коментара“* (`translateTextOnDemand`), който кешира превода директно в документа (`translations.<lang>`) и позволява превключване *„Виж оригинала / Виж превода“*.
6. **Визуализация на Soft-Deleted постове (само за Админ/Собственик)**:
   - В самата емисия (`/community`) и в административния инспектор (`/admin/moderation`) изтритите постове се оцветяват с предупредителна рамка и червен банер: *„Изтрита публикация (видима само за админ/собственик)“*, показващ кой и кога я е маркирал, плюс бутони **„Възстанови“** и **„Изтрий физически“**.
   - За пълната 4-слойна анти-хейт система и докладване вж. [02_MODERATION_AND_COMMUNITY_SAFETY.md](./02_MODERATION_AND_COMMUNITY_SAFETY.md).

---

## 6. Производствени Firestore Security Rules (`firestore.rules`)

Сигурността се гарантира на ниво сървър чрез следните правила, които не позволяват на обикновен потребител или модератор да изтрие физически документ или да възстанови вече изтрит пост:

```javascript
// Безопасно извличане на роля (без срив при липсващ документ или поле)
function userDocExists() {
  return isAuth() && exists(/databases/$(database)/documents/users/$(request.auth.uid));
}
function getUserRoleFromData(data) {
  return ('status' in data && data.status is map && 'level' in data.status && data.status.level is string)
    ? data.status.level
    : (('role' in data && data.role is string) ? data.role : 'user');
}
function getUserRole() {
  return userDocExists()
    ? getUserRoleFromData(get(/databases/$(database)/documents/users/$(request.auth.uid)).data)
    : 'user';
}
function isAdminOrOwner() {
  let role = getUserRole();
  return isAuth() && (role == 'admin' || role == 'owner');
}
function isModerator() {
  return isAuth() && getUserRole() == 'moderator';
}

function isNotRestoringDeletedPost() {
  return !(resource.data.get('is_deleted', false) == true &&
           request.resource.data.get('is_deleted', false) == false);
}
function isAuthorIdUnchanged() {
  return !request.resource.data.diff(resource.data).affectedKeys().hasAny(['authorId']);
}

match /community_posts/{postId} {
  allow read: if true;
  allow create: if isAuth() && (
    isAdminOrOwner() ||
    (
      (!('id' in request.resource.data) || request.resource.data.id == postId) &&
      request.resource.data.authorId is string &&
      request.resource.data.authorId.size() > 0 &&
      request.resource.data.get('is_deleted', false) == false
    )
  );
  allow update: if isAuth() && (
    isAdminOrOwner() ||
    (
      isModerator() &&
      isAuthorIdUnchanged() &&
      isNotRestoringDeletedPost()
    ) ||
    (
      'authorId' in resource.data &&
      resource.data.authorId == request.auth.uid &&
      resource.data.get('is_deleted', false) != true &&
      isAuthorIdUnchanged() &&
      isNotRestoringDeletedPost() &&
      !request.resource.data.diff(resource.data).affectedKeys().hasAny(['isHiddenByModerator', 'restoredAt', 'restoredBy'])
    ) ||
    (
      resource.data.get('is_deleted', false) != true &&
      request.resource.data.diff(resource.data).affectedKeys().hasOnly([
        'likes', 'comments', 'translations', 'reportedBy', 'reportsCount', 'isQuarantined', 'updatedAt'
      ])
    )
  );
  // САМО Администратор и Собственик могат да изтриват физически
  allow delete: if isAuth() && isAdminOrOwner();
}
```

---

## 7. Готов Промпт за AI Агент (Copy-Paste за нов проект)

```markdown
Искам да изградиш надежден модул „Социална Общност“ (`/community`, `src/lib/communityUtils.js` и правила в `firestore.rules`), следвайки тези задължителни архитектурни изисквания:

1. **Единствен източник на истина — индивидуални документи (`community_posts/{postId}`)**:
   - ЗАБРАНЕНО е да се съхраняват всички публикации в един общ документ с масив (`campaigns/community_feed`), за да не се губят данни при конкурентни действия.
   - Създаване/обновяване на пост: `setDoc(doc(db, 'community_posts', post.id), post, { merge: true })`.
   - Частични промени (редакция, заключване на коментари, превод на език): `updateDoc` само по променените полета.
   - Харесвания: атомарни `arrayUnion(uid)` / `arrayRemove(uid)`.
   - Коментари и доклади: задължително през `runTransaction` върху конкретния `community_posts/{postId}` документ.
   - Слушателят `onSnapshot` да използва `{ includeMetadataChanges: true }` и никога да не третира празен кеширан отговор (`snap.metadata.fromCache === true`) като празна база данни, нито да презаписва емисията с демо записи.

2. **Жизнен цикъл на изтриване (Soft-Delete + Одит + Физическо изтриване)**:
   - Обикновеният автор и модераторът могат да „изтрият“ публикация само чрез Soft-Delete (`is_deleted: true`, `deletedAt`, `deletedBy`, `deletedByEmail`, `deletedByName`, `deletedByRole`).
   - Soft-deleted постовете се скриват за гости, обикновени потребители, модератори и публични статистики, но остават видими **само за `admin` и `owner`** в `/community` и `/admin/moderation` с ясно обозначение „Изтрита публикация“, данни кой/кога я е изтрил, и бутони **„Възстанови“** и **„Изтрий физически“**.
   - Единствено `admin` и `owner` могат да възстановяват (`is_deleted: false`) или да изтриват физически (`deleteDoc`).
   - Всяко soft-delete, възстановяване и физическо изтриване задължително записва одит събитие в `activity_logs` чрез `logActivity(..., forceLog = true)`.

3. **Firestore Security Rules (`firestore.rules`)**:
   - Наложи правилата на сървърно ниво: `allow delete: if isAuth() && isAdminOrOwner();`, забрани на автори и модератори да връщат `is_deleted` от `true` на `false`, и ограничи останалите автентикирани потребители при `update` само до позволените ключове за взаимодействия (`likes`, `comments`, `translations`, `reportedBy`, `reportsCount`, `isQuarantined`, `updatedAt`) върху неизтрити постове.

4. **UI, Многоезичност и Медия**:
   - Поддържай филтри (Всички, Нови обекти, Най-харесвани, Моите), търсене, класация на Топ Автори (без soft-deleted постове), динамично извличане на аватари/имена от `users`, клиентско преоразмеряване на снимки преди Storage upload, автоматичен многоезичен превод при публикуване и 1-клик превод на публикации и коментари при четене.
   - Интегрирай 4-слойната анти-хейт защита от `02_MODERATION_AND_COMMUNITY_SAFETY.md`.
```

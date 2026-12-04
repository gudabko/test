# Databázové roly – nasadenie H01

Táto vetva odstraňuje spoločné runtime pripojenie. Nenasadzujte ju pred vytvorením všetkých piatich prihlasovacích rolí a nastavením ich Worker Secrets.

## 1. Neon

Použite SQL Editor alebo bezpečný PostgreSQL klient pripojený ako vlastník produkčnej databázy. Vytvorte päť NOVÝCH SQL rolí; každá má vlastné unikátne náhodné heslo. Zástupné hodnoty nižšie nahraďte lokálne vygenerovanými heslami. Neukladajte heslá do repozitára, chatu ani build logov. Prednostne použite bezpečný SQL klient; pri použití SQL Editora myslite na históriu dopytov. Nevytvárajte roly cez predvolené tlačidlo Neon Add role (môže prideliť neon_superuser).

```sql
CREATE ROLE demoweb_public LOGIN NOINHERIT NOCREATEDB NOCREATEROLE PASSWORD '<UNIKATNE_HESLO_1>';
CREATE ROLE demoweb_contact LOGIN NOINHERIT NOCREATEDB NOCREATEROLE PASSWORD '<UNIKATNE_HESLO_2>';
CREATE ROLE demoweb_registration LOGIN NOINHERIT NOCREATEDB NOCREATEROLE PASSWORD '<UNIKATNE_HESLO_3>';
CREATE ROLE demoweb_admin LOGIN NOINHERIT NOCREATEDB NOCREATEROLE PASSWORD '<UNIKATNE_HESLO_4>';
CREATE ROLE demoweb_audit LOGIN NOINHERIT NOCREATEDB NOCREATEROLE PASSWORD '<UNIKATNE_HESLO_5>';
```

Ak už niektorý názov existuje, overte jeho atribúty, členstvá a oprávnenia namiesto automatického prepisovania. Migrácia úmyselne odmietne roly s členstvami, vlastníctvom projektových objektov alebo privilegovanými atribútmi. Nepoužívajte tieto roly pre iné aplikácie.

## 2. Cloudflare runtime Secrets

Pre každú rolu použite connection string pre rovnakú produkčnú Neon vetvu/databázu a vlastné heslo; odporúča sa existujúci pooled endpoint, TLS sslmode=require. Heslo v URI musí byť URL-encoded. Pri hex hesle nie je potrebné ďalšie kódovanie.

| Secret | Login |
|---|---|
| PUBLIC_DATABASE_URL | demoweb_public |
| CONTACT_DATABASE_URL | demoweb_contact |
| REGISTRATION_DATABASE_URL | demoweb_registration |
| ADMIN_DATABASE_URL | demoweb_admin |
| AUDIT_DATABASE_URL | demoweb_audit |

Build Secret DATABASE_URL ponechajte s priamym (nepooled) pripojením vlastníka, ktoré má práva na migrácie. Je oddelený od runtime Secrets.

## 3. Nasadenie

Až po vytvorení rolí a nastavení Secrets zlúčte least-privilege-database do main a spustite bežný build. Migrácia 010 pridelí práva a vytvorí obmedzené verejné view a funkcie pre aktualizáciu stavu e-mailu. Odoberie CREATE na schéme public od PUBLIC a predvolené EXECUTE na nových funkciách migračného vlastníka; v zdieľanej databáze vopred skontrolujte dopad na ostatné aplikácie.

Po úspešnom nasadení a overení funkcií odstráňte runtime DATABASE_URL a DATABASE_URL_POOLED. Build Secret DATABASE_URL neodstraňujte. Odvolajte staré prezradené heslá až koordinovane s ich výmenou v build konfigurácii.

Nový kód nemá fallback na hlavné pripojenie. Chýbajúca alebo nesprávna rola spôsobí zlyhanie príslušnej funkcie. Rollback starého kódu vyžaduje kompatibilné pôvodné runtime pripojenie (neobnovujte prezradené heslo). Migrácia sa automaticky nevracia späť.

## 4. Overenie po nasadení

Skontrolujte verejné kurzy a galériu, kontaktný formulár, registráciu na testovací kurz, administratívne čítanie a úpravu kurzu, audit históriu a súkromné PDF. Skontrolujte aj neprítomnosť nadmerných oprávnení (nižšie), ideálne pripojením ako každá rola a read-only kontrolami.

```sql
SELECT rolname, rolcreaterole, rolcreatedb, rolsuper, rolbypassrls
FROM pg_roles WHERE rolname IN
('demoweb_public','demoweb_contact','demoweb_registration','demoweb_admin','demoweb_audit');

SELECT
 has_table_privilege('demoweb_public','public.public_active_courses','SELECT') AS public_courses_expected_true,
 has_table_privilege('demoweb_public','public.contact_submissions','SELECT') AS public_contacts_expected_false,
 has_column_privilege('demoweb_contact','public.contact_submissions','message','INSERT') AS contact_insert_expected_true,
 has_column_privilege('demoweb_contact','public.contact_submissions','message','SELECT') AS contact_read_expected_false,
 has_table_privilege('demoweb_registration','public.course_registrations','SELECT') AS registration_read_expected_false,
 has_table_privilege('demoweb_admin','public.admin_audit_log','DELETE') AS admin_audit_delete_expected_false,
 has_table_privilege('demoweb_audit','public.admin_audit_log','INSERT') AS audit_insert_expected_true,
 has_table_privilege('demoweb_audit','public.admin_audit_log','UPDATE') AS audit_update_expected_false,
 has_table_privilege('demoweb_audit','public.admin_audit_log','DELETE') AS audit_delete_expected_false,
 has_function_privilege('demoweb_registration','public.remove_course(uuid)','EXECUTE') AS registration_delete_course_expected_false;
```

Oddelenie rolí obmedzuje kompromitovanie jedného databázového pripojenia. Worker stále drží všetky runtime Secrets, takže úplné kompromitovanie Workera môže zasiahnuť všetky jeho roly. Audit nie je kryptograficky nemenný voči vlastníkovi databázy.

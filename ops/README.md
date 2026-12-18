# Автоматическая публикация ПланДач

На сервере проекта таймер systemd проверяет публичную ветку `kolabse/YardMap`
`main` примерно через минуту после завершения предыдущей проверки. При нескольких
быстрых слияниях публикуется последняя версия. Прямые коммиты в main также
учитываются. Для чтения GitHub токен не нужен.

Служба получает снимок Git, запускает тесты в одноразовом контейнере Node.js 24
без сети и записи в каталог исходников и повторно сверяет SHA ветки.
При успехе она переключает ссылку `/var/www/yardmap/current` на каталог
`releases/<SHA>`. Nginx продолжает работать. Служба проверяет каждый файл по
HTTPS через локальный Nginx с именем yardmap.mikefedd.ru и сверяет содержимое.
При ошибке этой проверки возвращается предыдущая ссылка. Таймер повторяет
неудачную попытку в следующем цикле.

На сайт попадают только index.html, style.css, script.js, модули js/*.js и
docs/rules/placement-rules.md. Для новых видов файлов или вложенных каталогов
обновите список в скрипте до выпуска. Тесты берутся из tests/*.test.js.
История хранит пять последних выпусков, исходную ручную версию и при необходимости
текущую и предыдущую версии.

## Проверка состояния

```sh
systemctl list-timers yardmap-deploy.timer
sudo journalctl -u yardmap-deploy.service -n 40 --no-pager
readlink /var/www/yardmap/current
git ls-remote https://github.com/kolabse/YardMap.git refs/heads/main
```

Для внеочередной проверки выполните `sudo systemctl start yardmap-deploy.service`.
Уже опубликованный SHA пропускается. Для штатного отката отмените проблемный
коммит в main и дождитесь прохождения тестов.

## Аварийный откат

Остановите таймер и дождитесь завершения активной публикации. Выберите
проверенный каталог из `releases` по записи `previous` в журнале. Из каталога
`/var/www/yardmap` создайте временную ссылку на него и замените current
атомарно. Укажите имя каталога в переменной RELEASE.

```sh
sudo systemctl disable --now yardmap-deploy.timer
systemctl is-active yardmap-deploy.service  # дождитесь inactive
cd /var/www/yardmap
test -f "releases/${RELEASE:?}/index.html" &&
  sudo ln -s "releases/$RELEASE" rollback.next &&
  sudo mv -Tf rollback.next current
curl -fsSI --resolve yardmap.mikefedd.ru:443:127.0.0.1 https://yardmap.mikefedd.ru/
```

После исправления main включите таймер снова.

## Установка и обновление службы

Изменения ops требуют отдельной проверки и установки администратором.
Служба никогда не устанавливает свою новую версию из main самостоятельно.
Нужны Linux с systemd, Python 3, Git, runuser, curl, Docker и локальный образ
Node.js с идентификатором NODE из скрипта. Проверьте идентификатор перед
установкой или очисткой образов. Nginx должен обслуживать текущую ссылку
с действующим сертификатом. Каталог releases и первая рабочая ссылка current
должны уже существовать. Из корня проверенного снимка выполните

```sh
sudo install -m 755 ops/yardmap-deploy /usr/local/sbin/
sudo install -m 644 ops/yardmap-deploy.service ops/yardmap-deploy.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl start yardmap-deploy.service
sudo systemctl enable --now yardmap-deploy.timer
```

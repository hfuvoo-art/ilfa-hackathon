import streamlit as st

from api_client import header, post

header("Перенос истории", "Визиты из медицинской системы клиники: выгрузите .xls и добавьте их в базу.")
st.write("Новые приёмы врач вводит на вкладке «Новый визит». Здесь — перенос архива: прошлые визиты, выгруженные "
         "из медицинской системы в `.xls` (например, при подключении нового филиала). "
         "Файлы сохранятся на сервере, загрузчик добавит в базу только новые визиты.")

files = st.file_uploader("Файлы «Визит № ….xls»", type=["xls"], accept_multiple_files=True)
if files and st.button("Загрузить", type="primary"):
    payload = [("files", (f.name, f.getvalue(), "application/vnd.ms-excel")) for f in files]
    with st.spinner("Загружаем…"):
        r = post("/upload", files=payload)
    if r.ok:
        data = r.json()
        st.cache_data.clear()  # графики аналитики пересчитаются по новым данным
        st.success(f"Сохранено файлов: {len(data['saved'])}")
        st.info(data["message"])
    else:
        st.error(r.text)

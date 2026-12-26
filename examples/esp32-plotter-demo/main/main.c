// Prints four kinds of log lines to learn Cereal's plotter with. See README.md.
// It needs no wiring: the sensor values are made up, and the heap values are real.
#include <math.h>
#include <stdio.h>
#include <stdlib.h>

#include "esp_heap_caps.h"
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

#define TICK_MS 100
#define BLOCKS 20
#define BLOCK_BYTES 2048
#define WORK_BYTES 16384

// Lesson 1: a line of only "name:value" pairs. Cereal plots it by itself.
static void print_climate(int tick)
{
    float t = tick * TICK_MS / 1000.0f;
    float noise = (rand() % 100) / 500.0f;
    printf("temp:%.2f humidity:%.2f\n", 24 + 3 * sinf(t / 5) + noise, 45 + 8 * cosf(t / 8) + noise);
}

// Lessons 2 and 3: numbers inside a sentence, printed at two moments.
static void print_heap(const char *moment)
{
    ESP_LOGI("app", "%s work heap: 8bit=%u bytes, 32bit=%u bytes, exec=%u bytes", moment,
             (unsigned)heap_caps_get_free_size(MALLOC_CAP_8BIT),
             (unsigned)heap_caps_get_free_size(MALLOC_CAP_32BIT),
             (unsigned)heap_caps_get_free_size(MALLOC_CAP_EXEC));
}

// Leaks one block per second, then frees them all, which draws a sawtooth.
static void use_memory(void)
{
    static void *blocks[BLOCKS];
    static int used;

    if (used == BLOCKS) {
        while (used > 0) {
            free(blocks[--used]);
        }
    }
    blocks[used++] = malloc(BLOCK_BYTES);

    print_heap("before");
    void *work = malloc(WORK_BYTES);
    print_heap("after");
    free(work);
}

// Lesson 4: two values that belong together, for an X and Y chart.
static void print_diode(void)
{
    static int step;
    float volts = 0.40f + 0.01f * step;
    float milliamps = 1e-6f * (expf(volts / 0.05f) - 1);
    ESP_LOGI("diode", "sweep v=%.2f V, i=%.4f mA", volts, milliamps);
    step = (step + 1) % 36;
}

// Lesson 5: a number without a ":" or "=" in front of it.
static void print_signal(void)
{
    ESP_LOGW("radio", "signal is %d dBm, still connected", -60 - rand() % 15);
}

void app_main(void)
{
    for (int tick = 0;; tick++) {
        print_climate(tick);
        if (tick % 2 == 0) print_diode();
        if (tick % 10 == 0) use_memory();
        if (tick % 20 == 0) print_signal();
        vTaskDelay(pdMS_TO_TICKS(TICK_MS));
    }
}
